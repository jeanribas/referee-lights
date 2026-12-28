// O processo do histórico: prazo, morte, renascimento com espera crescente e
// desistência, sem nunca derrubar o processo.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RoomLog, ROOM_LOG_LIMITS } from '../src/room-log.js';
import { LogProcess, PROCESS_LIMITS } from '../src/room-log-process.js';

const BROKEN = new URL('./broken-log-child.mjs', import.meta.url);
let dir: string;
let now = 1_000_000;
let warnings: string[] = [];
const threads: LogProcess[] = [];
let broken: 'hang' | 'die' | 'abort' | undefined;
/** O gravador morto leva um instante para sair; até lá não nasce outro. */
const settle = () => new Promise((r) => setTimeout(r, 300));

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-thread-'));
  now = 1_000_000;
  warnings = [];
});

afterEach(async () => {
  broken = undefined;
  RoomLog.defaults.childUrl = undefined;
  RoomLog.defaults.childEnv = undefined;
  while (threads.length) await threads.pop()?.terminate();
  rmSync(dir, { recursive: true, force: true });
});

function thread(childUrl?: URL): LogProcess {
  const created = new LogProcess(path.join(dir, 'room-log.db'), {
    childUrl,
    childEnv: broken ? { ROOM_LOG_TEST_BROKEN: broken } : undefined,
    now: () => now,
    warn: (m) => warnings.push(m)
  });
  threads.push(created);
  return created;
}

const load = (t: LogProcess, timeoutMs = 3000) => t.request({ op: 'load', sinceMs: 0 }, timeoutMs);

/** Servidor de mentira: cria o gravador, avisa o número dele e fica parado. */
const PARENT = `
  import('./src/room-log-process.ts').then(async ({ LogProcess }) => {
    const log = new LogProcess(process.argv[1]);
    await log.request({ op: 'load', sinceMs: 0 }, 5000);
    console.log(log.pid);
    setInterval(() => {}, 1000);
  });
`;

describe('LogProcess', () => {
  it('atende pelo processo de verdade', async () => {
    expect(await load(thread())).toEqual([]);
  });

  it('sem resposta no prazo, rejeita; restart cria outra depois da espera', async () => {
    broken = 'hang';
    const t = thread(BROKEN);
    await expect(load(t, 200)).rejects.toMatchObject({ code: 'CHILD_TIMEOUT' });
    t.restart();
    await expect(load(t, 200)).rejects.toMatchObject({ code: 'CHILD_WAIT' });
    await settle();
    now += PROCESS_LIMITS.backoffMs;
    await expect(load(t, 200)).rejects.toMatchObject({ code: 'CHILD_TIMEOUT' });
  });

  it('morrendo sempre: espera dobra, renasce 5 vezes por hora e desiste com uma linha', async () => {
    broken = 'die';
    const t = thread(BROKEN);
    await expect(load(t)).rejects.toMatchObject({ code: 'CHILD_DIED' });
    for (let n = 1; n <= PROCESS_LIMITS.restartsPerHour; n++) {
      const wait = PROCESS_LIMITS.backoffMs * 2 ** (n - 1);
      now += wait - 1;
      await expect(load(t)).rejects.toMatchObject({ code: 'CHILD_WAIT' });
      now += 1;
      await expect(load(t)).rejects.toMatchObject({ code: 'CHILD_DIED' });
    }
    now += 60_000;
    await expect(load(t)).rejects.toMatchObject({ code: 'CHILD_OFF' });
    await expect(load(t)).rejects.toMatchObject({ code: 'CHILD_OFF' });
    expect(warnings.filter((w) => /morreu vezes demais/.test(w))).toHaveLength(1);
    // passada a hora, tenta de novo
    now += PROCESS_LIMITS.hourMs;
    await expect(load(t)).rejects.toMatchObject({ code: 'CHILD_DIED' });
  }, 30_000);

  it('queda nativa do gravador: rejeita e o processo que pediu segue', async () => {
    broken = 'abort';
    await expect(load(thread(BROKEN))).rejects.toMatchObject({ code: 'CHILD_DIED' });
  });

  it('o filho não herda segredo, não recebe porta nem inspeção', async () => {
    process.env.MASTER_PASSWORD = 'segredo-de-teste';
    const t = thread();
    await load(t);
    const seen = execFileSync('ps', ['eww', '-p', String(t.pid), '-o', 'command=']).toString();
    delete process.env.MASTER_PASSWORD;
    expect(seen).toContain('room-log-child');
    expect(seen).not.toContain('segredo-de-teste');
    expect(seen).not.toContain('--inspect');
    process.kill(t.pid!, 'SIGUSR1');
    await settle();
    expect(() => execFileSync('lsof', ['-nP', '-a', '-p', String(t.pid), '-iTCP', '-sTCP:LISTEN'])).toThrow();
    expect(await load(t)).toEqual([]);
  });

  it('o filho sai sozinho em até 1 s quando o pai morre com SIGKILL', async () => {
    const parent = spawn(process.execPath, ['--import', 'tsx', '-e', PARENT, path.join(dir, 'room-log.db')], {
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const pid = await new Promise<number>((resolve) => parent.stdout.once('data', (d) => resolve(Number(d))));
    const alive = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    expect(alive()).toBe(true);
    parent.kill('SIGKILL');
    await expect.poll(alive, { timeout: 1000, interval: 50 }).toBe(false);
  }, 20_000);

  it('gravador sem responder: pausa após cinco prazos e fecha no prazo', async () => {
    broken = 'hang';
    RoomLog.defaults.childUrl = BROKEN;
    RoomLog.defaults.childEnv = { ROOM_LOG_TEST_BROKEN: 'hang' };
    const log = new RoomLog({ file: path.join(dir, 'room-log.db'), warn: (m) => warnings.push(m), flushMs: 3_600_000 });
    log.join('a', 'ABCD', 'left', 1, true);
    const started = performance.now();
    for (let i = 0; i < ROOM_LOG_LIMITS.failedWrites; i++) await log.flush();
    expect(performance.now() - started).toBeGreaterThan(6000);
    expect(warnings.filter((w) => /pausado por 10 min/.test(w))).toHaveLength(1);
    const closing = performance.now();
    await log.close(500);
    expect(performance.now() - closing).toBeLessThan(1500);
  }, 40_000);
});
