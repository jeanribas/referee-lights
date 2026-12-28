// Lado do servidor: entrega pedidos ao processo do histórico com prazo, mata o
// que não responde e o faz renascer, com espera crescente, se cair. Nunca há
// dois vivos: o novo só nasce depois de o anterior ter saído.
import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import type { LogOp } from './room-log-ops.js';

export interface LogChannel {
  request<T>(request: LogOp, timeoutMs: number): Promise<T>;
  /** Processo que não responde: mata; o próximo pedido cria outro. */
  restart(): void;
  terminate(): Promise<void>;
}

export const PROCESS_LIMITS = { restartsPerHour: 5, backoffMs: 1000, hourMs: 3600_000, exitMs: 2000 };

export class LogProcessError extends Error {
  constructor(readonly code: 'CHILD_TIMEOUT' | 'CHILD_DIED' | 'CHILD_WAIT' | 'CHILD_OFF') {
    super(code);
  }
}

export interface LogProcessOptions {
  childUrl?: URL;
  /** Variáveis a mais para o filho (testes). */
  childEnv?: Record<string, string>;
  now?: () => number;
  warn?: (message: string) => void;
}

interface Pending {
  resolve: (value: never) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

// Rodando do fonte (dev e testes) o filho entra pelo arquivo que registra o tsx
const CHILD_URL = new URL(
  import.meta.url.endsWith('.ts') ? './room-log-child.dev.mjs' : './room-log-child.js',
  import.meta.url
);
/** O filho não herda segredo nem configuração: só o que o Node e o SQLite usam. */
const INHERITED_ENV = ['NODE_ENV', 'TZ', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT'];
/** Sem inspeção: `SIGUSR1` não abre a porta do depurador no filho. */
const CHILD_ARGS = process.allowedNodeEnvironmentFlags.has('--disable-sigusr1') ? ['--disable-sigusr1'] : [];

export class LogProcess implements LogChannel {
  private child: ChildProcess | null = null;
  /** Morto ou mandado sair, mas ainda não saiu: enquanto existir, não nasce outro. */
  private leaving: ChildProcess | null = null;
  private readonly pending = new Map<number, Pending>();
  private deaths: number[] = [];
  private lastId = 0;
  private gaveUp = false;
  private closed = false;

  constructor(
    private readonly file: string,
    private readonly options: LogProcessOptions = {}
  ) {}

  get pid(): number | undefined {
    return this.child?.pid;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private ensure(): ChildProcess {
    if (this.closed) throw new LogProcessError('CHILD_OFF');
    if (this.child) return this.child;
    if (this.leaving) throw new LogProcessError('CHILD_WAIT');
    const now = this.now();
    this.deaths = this.deaths.filter((at) => now - at < PROCESS_LIMITS.hourMs);
    if (this.deaths.length > PROCESS_LIMITS.restartsPerHour) {
      if (!this.gaveUp) {
        this.gaveUp = true;
        this.options.warn?.('histórico da sala pausado: o gravador morreu vezes demais na última hora');
      }
      throw new LogProcessError('CHILD_OFF');
    }
    const last = this.deaths.at(-1);
    if (last !== undefined && now - last < PROCESS_LIMITS.backoffMs * 2 ** (this.deaths.length - 1)) {
      throw new LogProcessError('CHILD_WAIT');
    }
    this.gaveUp = false;

    const env: NodeJS.ProcessEnv = { ...this.options.childEnv };
    for (const name of INHERITED_ENV) if (process.env[name] !== undefined) env[name] = process.env[name];
    const child = fork(fileURLToPath(this.options.childUrl ?? CHILD_URL), [this.file], {
      env,
      execArgv: CHILD_ARGS,
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc']
    });
    child.on('message', (raw) => {
      const message = raw as { id: number; result?: unknown; error?: { code?: string; message?: string } };
      const pending = this.take(message.id);
      if (!pending) return;
      if (message.error) pending.reject(Object.assign(new Error(message.error.message), { code: message.error.code }));
      else pending.resolve(message.result as never);
    });
    // Sem ouvinte, uma falha ao criar ou ao enviar derrubaria o servidor
    child.on('error', (error) => {
      this.options.warn?.(`histórico da sala: erro no gravador (${error.message})`);
      // Não chegou a nascer: não haverá `exit`
      if (child.pid === undefined) this.gone(child);
    });
    child.on('exit', () => this.gone(child));
    // O filho não segura o servidor vivo (depois dos ouvintes, que seguram o canal)
    child.unref();
    child.channel?.unref();
    this.child = child;
    return child;
  }

  private take(id: number): Pending | undefined {
    const pending = this.pending.get(id);
    if (pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
    }
    return pending;
  }

  private gone(child: ChildProcess): void {
    if (this.leaving === child) this.leaving = null;
    if (this.child !== child) return;
    this.child = null;
    this.deaths.push(this.now());
    this.rejectAll();
  }

  private rejectAll(): void {
    for (const id of [...this.pending.keys()]) this.take(id)?.reject(new LogProcessError('CHILD_DIED'));
  }

  request<T>(request: LogOp, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const child = this.ensure();
      const id = ++this.lastId;
      // O timer segura o servidor enquanto há pedido em aberto
      const timer = setTimeout(() => this.take(id)?.reject(new LogProcessError('CHILD_TIMEOUT')), timeoutMs);
      this.pending.set(id, { resolve: resolve as (value: never) => void, reject, timer });
      const failed = (error: Error) => this.take(id)?.reject(error);
      try {
        child.send({ id, request }, (error) => error && failed(error));
      } catch (error) {
        failed(error as Error);
      }
    });
  }

  restart(): void {
    const child = this.child;
    if (!child) return;
    this.leaving = child;
    this.gone(child);
    this.leaving = child;
    child.kill('SIGKILL');
  }

  /**
   * Fecha o canal: o filho grava o que já recebeu e sai sozinho. Só é morto se
   * não sair. Se o servidor sair antes, o filho termina por conta própria.
   */
  async terminate(): Promise<void> {
    this.closed = true;
    const child = this.child;
    this.child = null;
    this.rejectAll();
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    child.ref();
    if (child.connected) child.disconnect();
    const kill = setTimeout(() => child.kill('SIGKILL'), PROCESS_LIMITS.exitMs);
    await exited;
    clearTimeout(kill);
  }
}
