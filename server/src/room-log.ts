// Gravador do histórico da sala. Guarda em memória e entrega em lote, um por
// vez, ao processo que cuida do arquivo; qualquer falha aqui fica aqui: a
// competição nunca espera nem depende deste módulo.
// Sala e papel chegam de quem já autenticou o socket, nunca do lote da tela.
import { randomInt } from 'node:crypto';

import {
  BATCH_LIMITS,
  COMMAND,
  KIND, PAUSE_REASON,
  LEAVE_REASON,
  packState,
  parseScreenBatch,
  REFUSAL,
  RESULT,
  ROLE_CODE,
  type CommandName,
  type CompactableState,
  type RoleName,
  type ScreenEvent
} from './room-log-codes.js';
import type {
  EventTuple,
  ListFilter,
  LogDevice,
  LogEvent,
  LogRoom,
  LogWrite,
  OpenLog,
  WriteResult
} from './room-log-store.js';
import type { LogOp } from './room-log-ops.js';
import { LogProcess, type LogChannel } from './room-log-process.js';

export const ROOM_LOG_LIMITS = {
  queue: 5000,
  /** Fatia da fila para as telas; o resto é reservado ao que o servidor conta. */
  screenShare: 0.6,
  /** Fatia da fila que uma sala sozinha pode ocupar. */
  roomShare: 0.25,
  pendingRooms: 50_000,
  devicesPerRoom: 40,
  eventsPerDevice: 40_000,
  screenEventsPerRoom: 80_000,
  serverEventsPerRoom: 40_000,
  /** Recusas de entrada por sala: quem erra o PIN não enche o registro alheio. */
  refusalsPerRoom: 200,
  eventsPerIpPerDay: 500_000,
  /** Fatia da cota do IP para as telas (mouse, rolagem, toques); o resto é do servidor. */
  ipScreenShare: 0.6,
  batchBurst: 5,
  batchPerSecond: 1,
  fileBytes: 512 * 1024 * 1024,
  minFreeBytes: 1024 * 1024 * 1024,
  retentionMs: 30 * 86_400_000,
  /** Sem evento por este tempo, o mesmo código abre um registro novo. */
  idleMs: 6 * 3600_000,
  failedWrites: 5,
  /** Prazos de resposta do gravador: gravação, leitura do painel e limpeza. */
  writeTimeoutMs: 2000,
  readTimeoutMs: 5000,
  purgeTimeoutMs: 10 * 60_000,
  pauseMs: 10 * 60_000,
  rooms: 5000,
  ips: 5000
} as const;

const MAINTENANCE_MS = 60_000;
const PRUNE_EVERY_MS = 86_400_000;
/** Discordância do relógio do aparelho que só vale depois de 3 lotes seguidos. */
const CLOCK_TOLERANCE_MS = 2000;
const CLOCK_WINDOW = 20;
const CLOCK_CONFIRMATIONS = 3;

export type BatchError = 'invalid_payload' | 'not_authorised' | 'recording_off' | 'unavailable' | 'rate_limited' | 'limit';
export type BatchAck = { ok: true } | { error: BatchError };

export interface RoomLogOptions {
  /** Estado atual de uma sala, para o retrato que segue o "gravação voltou". */
  stateOf?: (code: string) => { rev: number; snapshot: Parameters<RoomLog['state']>[2] } | null;
  file: string;
  now?: () => number;
  /** Sem isto, o gravador mede o disco. */
  freeBytes?: () => number;
  warn?: (message: string) => void;
  channel?: LogChannel;
  flushMs?: number;
}

interface Device {
  record: LogDevice;
  /** Número do aparelho no banco, quando já gravado. */
  dbDev: number | null;
  /** Quedas ainda por somar no banco (as da sala são a soma das dos aparelhos). */
  drops: number;
  events: number;
  sockets: number;
  lastBatch: number | null;
  offsets: number[];
  disagreeing: number[];
  rtts: number[];
  commands: number[];
  /** Saiu sem pedir: vira queda se voltar, ou se sumiu sem sinal e a sala seguiu. */
  left: 'silent' | 'closed' | null;
  dropCounted: boolean;
  /** Conexões antigas, ainda abertas, cuja queda já foi contada na volta. */
  counted: number;
}

interface Entry {
  log: LogRoom;
  devices: Map<number, Device>;
  serverEvents: number;
  screenEvents: number;
  refusals: number;
  lost: number;
  lastRev: number;
  lastPhase: string;
  sentAt: Map<number, number>;
  /** IP de quem agiu por último: é dele a conta do estado que a ação gerar. */
  ip: string;
  sockets: number;
  queued: number;
}

interface Binding {
  websocket: boolean;
  code: string;
  role: RoleName;
  entry: Entry;
  dev: number;
  ip: string;
  tokens: number;
  tokensAt: number;
}

interface Queued {
  entry: Entry;
  event: LogEvent;
}

/** Entrega em andamento: repetida igual até o gravador confirmar. */
interface Delivery {
  writeId: number;
  entries: Entry[];
  writes: LogWrite[];
  size: number;
  screen: number;
  counts: Map<Entry, number>;
}

/** `ip`: conta o evento no limite daquele IP (lotes de tela são contados antes, inteiros). */
type NewEvent = { kind: number; batch?: number; ip?: string; t?: number; dev?: number; rev?: number | null; a?: number | null; b?: number | null; c?: number | null; d?: number | null };

const isPointer = (kind: number) => kind === KIND.mouse || kind === KIND.scroll;

export class RoomLog {
  /** Ajustável pelos testes, que não têm como passar opção pelo servidor. */
  static defaults: { flushMs: number; childUrl?: URL; childEnv?: Record<string, string> } = { flushMs: 2000 };

  private readonly channel: LogChannel;
  /** Identifica as entregas deste processo, para nenhuma entrar duas vezes. */
  private readonly writer = randomInt(1, 2 ** 47);
  private writeId = 0;
  private delivery: Delivery | null = null;
  private flushing: Promise<void> | null = null;
  private maintaining: Promise<void> | null = null;
  private readonly loading: Promise<void>;
  private readonly entries = new Map<string, Entry>();
  private readonly dirty = new Set<Entry>();
  private readonly bindings = new Map<string, Binding>();
  private readonly ipUse = new Map<string, { day: number; count: number; screen: number }>();
  /** Salas criadas que ainda não geraram evento: não ocupam vaga. */
  private readonly pending = new Map<string, { sessionId: number | null; ip: string; at: number }>();
  private queue: Queued[] = [];
  private pointerQueued = 0;
  private screenQueued = 0;

  private enabled = true;
  private closed = false;
  private diskFull = false;
  private pausedUntil = 0;
  /** Desde quando, e por quê, nada está sendo gravado. */
  private stopped: { at: number; reason: number } | null = null;
  /** Falhou e ainda não voltou a gravar. */
  private failing = false;
  private lastWarnAt = 0;
  private failures = 0;
  private lastPruneAt = 0;
  private readonly timers: NodeJS.Timeout[] = [];

  private readonly now: () => number;
  private readonly warn: (message: string) => void;

  constructor(private readonly options: RoomLogOptions) {
    this.now = options.now ?? Date.now;
    this.warn = options.warn ?? (() => {});
    this.channel =
      options.channel ??
      new LogProcess(options.file, {
        childUrl: RoomLog.defaults.childUrl,
        childEnv: RoomLog.defaults.childEnv,
        now: this.now,
        warn: this.warn
      });
    this.loading = this.resume();
    void this.maintain();
    this.timers.push(
      setInterval(() => {
        if (!this.flushing) void this.flush();
      }, options.flushMs ?? RoomLog.defaults.flushMs),
      setInterval(() => void this.maintain(), MAINTENANCE_MS)
    );
    for (const timer of this.timers) timer.unref();
  }

  // --- estado do gravador ---

  /** Ligado: aceita eventos das telas, mesmo numa pausa passageira por falha. */
  get accepting(): boolean {
    return this.enabled && !this.closed;
  }

  /** `null` = gravando de fato. */
  get reason(): 'manual' | 'failure' | null {
    if (!this.enabled) return 'manual';
    return this.closed || this.failing || !this.available() ? 'failure' : null;
  }

  get recording(): boolean {
    return this.reason === null;
  }

  /** Resolve quando os registros abertos foram lidos (ou a leitura desistiu). */
  ready(): Promise<void> {
    return this.loading;
  }

  /** Parar espera sair o que já estava na fila, com o "parou" no fim. */
  async setRecording(on: boolean): Promise<void> {
    if (on) {
      this.enabled = true;
      this.maybeResume();
      return;
    }
    if (this.enabled && this.available()) {
      for (const entry of this.connected()) {
        if (entry.log.events > 0) this.push(entry, { kind: KIND.stopped, a: PAUSE_REASON.manual });
      }
    }
    this.enabled = false;
    this.halt(PAUSE_REASON.manual);
    await this.flush();
    // havia uma entrega a caminho: a segunda leva o "parou"
    if (this.queue.length > 0) await this.flush();
  }

  private connected(): Entry[] {
    // cópia: gravar um evento reordena o mapa
    return [...this.entries.values()].filter((entry) => entry.sockets > 0);
  }

  private halt(reason: number): void {
    this.stopped ??= { at: this.now(), reason };
  }

  /** Voltou a gravar: diz há quanto tempo parou e como cada sala está agora. */
  private maybeResume(): void {
    const stopped = this.stopped;
    if (!stopped || !this.enabled || this.closed || !this.available()) return;
    this.stopped = null;
    // o que caiu ou voltou durante a pausa não se sabe: ninguém conta queda por isso
    for (const entry of this.entries.values()) {
      for (const device of entry.devices.values()) {
        device.left = null;
        device.counted = 0;
        device.dropCounted = false;
      }
    }
    for (const entry of this.connected()) {
      const code = entry.log.code;
      const current = this.options.stateOf?.(code) ?? null;
      // sala criada na pausa começa a existir agora
      if (entry.log.events === 0) entry.log.startedMs = this.now();
      this.push(entry, { kind: KIND.resumed, rev: current?.rev ?? null, a: stopped.reason, b: this.now() - stopped.at });
      this.portraits(entry);
      if (current) {
        entry.lastRev = -1;
        this.state(code, current.rev, current.snapshot);
      }
    }
  }

  private available(): boolean {
    return !this.diskFull && this.now() >= this.pausedUntil;
  }

  private pause(reason: string): void {
    this.pausedUntil = this.now() + ROOM_LOG_LIMITS.pauseMs;
    this.halt(PAUSE_REASON.failure);
    this.failures = 0;
    this.failing = true;
    this.lastWarnAt = this.now();
    this.warn(`histórico da sala pausado por 10 min: ${reason}`);
  }

  private fail(error: unknown): void {
    const code = (error as { code?: string } | null)?.code;
    // Esperando o gravador renascer não é falha nova
    if (code === 'CHILD_WAIT') return;
    if (code === 'CHILD_OFF') {
      this.pausedUntil = this.now() + ROOM_LOG_LIMITS.pauseMs;
      this.failing = true;
      this.halt(PAUSE_REASON.failure);
      this.remind();
      return;
    }
    this.failures += 1;
    if (this.failures < ROOM_LOG_LIMITS.failedWrites) return;
    this.pause(code ?? 'erro ao gravar');
    if (code === 'CHILD_TIMEOUT') this.channel.restart();
  }

  /** Enquanto durar a falha, uma linha a cada 10 min. */
  private remind(): void {
    if (!this.failing || this.now() - this.lastWarnAt < ROOM_LOG_LIMITS.pauseMs) return;
    this.lastWarnAt = this.now();
    this.warn('histórico da sala sem gravar: o gravador continua falhando');
  }

  private async resume(): Promise<void> {
    try {
      const open = await this.channel.request<OpenLog[]>(
        { op: 'load', sinceMs: this.now() - ROOM_LOG_LIMITS.idleMs },
        ROOM_LOG_LIMITS.writeTimeoutMs
      );
      for (const log of open) {
        if (this.entries.has(log.room.code)) continue;
        const entry = this.newEntry(log.room.code, log.room.sessionId);
        // Decisões e quedas em memória são só o que falta somar no banco
        entry.log = { ...log.room, decisions: 0, drops: 0 };
        entry.serverEvents = log.serverEvents;
        entry.screenEvents = log.screenEvents;
        for (const record of log.devices) {
          const device = this.newDevice(record);
          device.dbDev = record.dev;
          device.events = log.deviceEvents.get(record.dev) ?? 0;
          entry.devices.set(record.dev, device);
        }
        this.entries.set(log.room.code, entry);
      }
    } catch (error) {
      this.fail(error);
    }
  }

  /** Disco, tamanho do arquivo e guarda de 30 dias. */
  maintain(): Promise<void> {
    this.maintaining ??= this.runMaintenance().finally(() => (this.maintaining = null));
    return this.maintaining;
  }

  private async runMaintenance(): Promise<void> {
    if (this.closed) return;
    try {
      const free = this.options.freeBytes
        ? this.options.freeBytes()
        : await this.channel.request<number>({ op: 'disk' }, ROOM_LOG_LIMITS.readTimeoutMs);
      this.diskFull = free < ROOM_LOG_LIMITS.minFreeBytes;
      if (this.diskFull) this.halt(PAUSE_REASON.failure);
    } catch {
      this.diskFull = false;
    }
    if (this.closed || this.now() < this.pausedUntil) return;
    const due = this.now() - this.lastPruneAt >= PRUNE_EVERY_MS;
    if (due) this.lastPruneAt = this.now();
    try {
      await this.channel.request(
        {
          op: 'purge',
          beforeMs: due ? this.now() - ROOM_LOG_LIMITS.retentionMs : null,
          limitBytes: ROOM_LOG_LIMITS.fileBytes
        },
        ROOM_LOG_LIMITS.purgeTimeoutMs
      );
      // Sem nada para entregar, o gravador respondendo basta para sair da falha
      if (!this.delivery && this.queue.length === 0) {
        this.failures = 0;
        this.failing = false;
      }
    } catch (error) {
      if (!this.closed) this.fail(error);
    }
    this.remind();
  }

  /** Uma entrega por vez; resolve quando o gravador confirma ou o prazo estoura. */
  async flush(): Promise<void> {
    while (this.flushing) await this.flushing;
    this.maybeResume();
    if (this.closed || this.now() < this.pausedUntil) return;
    this.flushing = this.deliver().finally(() => (this.flushing = null));
    await this.flushing;
  }

  private async deliver(): Promise<void> {
    const delivery = (this.delivery ??= this.nextDelivery());
    if (!delivery) return;
    let results: WriteResult[];
    try {
      results = await this.channel.request<WriteResult[]>(
        { op: 'write', token: { writer: this.writer, writeId: delivery.writeId }, writes: delivery.writes },
        ROOM_LOG_LIMITS.writeTimeoutMs
      );
    } catch (error) {
      this.fail(error);
      return;
    }
    this.failures = 0;
    this.failing = false;
    this.delivery = null;
    this.screenQueued -= delivery.screen;
    for (const [entry, count] of delivery.counts) entry.queued -= count;
    delivery.entries.forEach((entry, index) => {
      const result = results[index];
      if (!result) return;
      entry.log.id = result.id;
      for (const [local, dev] of result.devices) {
        const device = entry.devices.get(local);
        if (device) device.dbDev = dev;
      }
    });
  }

  /** Tira da fila o que será entregue, numa cópia que não muda mais. */
  private nextDelivery(): Delivery | null {
    if (!this.available()) {
      // Sala encerrada não espera o disco voltar
      for (const entry of this.dirty) {
        if (entry.queued === 0 && this.entries.get(entry.log.code) !== entry) this.dirty.delete(entry);
      }
    } else {
      for (const entry of this.dirty) {
        if (entry.lost === 0) continue;
        const lost = entry.lost;
        if (this.push(entry, { kind: KIND.lost, a: lost })) entry.lost = 0;
      }
    }

    const writes = new Map<Entry, LogWrite>();
    for (const entry of this.dirty) {
      // Sala criada e nunca usada não vira registro
      if (entry.log.id !== null || entry.log.events > 0) {
        writes.set(entry, {
          room: { ...entry.log },
          events: [],
          devices: [...entry.devices.values()].map(({ record, dbDev, drops }) => ({ ...record, dbDev, drops }))
        });
        for (const device of entry.devices.values()) device.drops = 0;
        entry.log.decisions = 0;
        entry.log.drops = 0;
      }
      if (entry.lost === 0) this.dirty.delete(entry);
    }
    if (writes.size === 0) return null;

    const delivery: Delivery = {
      writeId: ++this.writeId,
      entries: [...writes.keys()],
      writes: [...writes.values()],
      size: this.queue.length,
      screen: 0,
      counts: new Map()
    };
    for (const { entry, event } of this.queue) {
      writes.get(entry)?.events.push(event);
      delivery.counts.set(entry, (delivery.counts.get(entry) ?? 0) + 1);
      if (event.kind >= KIND.pageOpen) delivery.screen += 1;
    }
    this.queue = [];
    this.pointerQueued = 0;
    return delivery;
  }

  /** Entrega o que falta dentro do prazo e encerra o gravador. */
  async close(deadlineMs: number = ROOM_LOG_LIMITS.readTimeoutMs): Promise<void> {
    if (this.closed) return;
    for (const timer of this.timers) clearInterval(timer);
    let expired: NodeJS.Timeout | undefined;
    const drain = async () => {
      for (let turn = 0; turn < 3 && (this.delivery || this.dirty.size > 0); turn++) await this.flush();
      this.closed = true;
      await this.channel.request({ op: 'close' }, deadlineMs);
    };
    await Promise.race([
      drain().catch(() => {}),
      new Promise<void>((resolve) => (expired = setTimeout(resolve, deadlineMs)))
    ]);
    clearTimeout(expired);
    this.closed = true;
    await this.channel.terminate().catch(() => {});
  }

  // --- registros em memória ---

  private newEntry(code: string, sessionId: number | null): Entry {
    const now = this.now();
    return {
      log: {
        id: null, code, sessionId, startedMs: now, lastMs: now, endedMs: null,
        events: 0, decisions: 0, screens: 0, firstUse: null, drops: 0, truncated: 0
      },
      devices: new Map(),
      serverEvents: 0,
      screenEvents: 0,
      refusals: 0,
      lost: 0,
      // -1: nenhum estado gravado ainda (0 é o estado inicial da sala)
      lastRev: -1,
      lastPhase: 'idle',
      sentAt: new Map(),
      ip: '',
      sockets: 0,
      queued: 0
    };
  }

  /** O mapa fica em ordem de última atividade; sala com tela conectada não sai. */
  private remember(code: string, entry: Entry): Entry {
    this.entries.delete(code);
    if (this.entries.size >= ROOM_LOG_LIMITS.rooms) {
      for (const [other, candidate] of this.entries) {
        if (candidate.sockets > 0) continue;
        this.entries.delete(other);
        break;
      }
    }
    this.entries.set(code, entry);
    return entry;
  }

  private entryFor(code: string): Entry {
    this.maybeResume();
    const entry = this.entries.get(code);
    if (entry && this.now() - entry.log.lastMs <= ROOM_LOG_LIMITS.idleMs) return entry;
    const created = this.pending.get(code);
    this.pending.delete(code);
    const fresh = this.newEntry(code, created?.sessionId ?? entry?.log.sessionId ?? null);
    fresh.ip = created?.ip ?? entry?.ip ?? '';
    if (created && this.now() - created.at <= ROOM_LOG_LIMITS.idleMs) fresh.log.startedMs = created.at;
    if (entry) this.handOver(entry, fresh);
    this.remember(code, fresh);
    if (entry) this.portraits(fresh);
    return fresh;
  }

  /** Registro novo da mesma sala: as telas conectadas e seus aparelhos vão junto. */
  private handOver(old: Entry, fresh: Entry): void {
    fresh.lastRev = old.lastRev;
    fresh.lastPhase = old.lastPhase;
    for (const binding of this.bindings.values()) {
      if (binding.entry !== old) continue;
      binding.entry = fresh;
      fresh.sockets += 1;
      const device = old.devices.get(binding.dev);
      if (!device || fresh.devices.has(binding.dev)) continue;
      // Registro novo: o banco ainda vai numerar o aparelho nele
      fresh.devices.set(binding.dev, { ...device, dbDev: null, drops: 0, events: 0, commands: [] });
      fresh.log.screens = fresh.devices.size;
      this.dirty.add(fresh);
    }
    old.sockets = 0;
    if (old.log.events === 0) return;
    old.log.endedMs = old.log.lastMs;
    this.dirty.add(old);
  }

  private newDevice(record: LogDevice): Device {
    return {
      record, dbDev: null, drops: 0, events: 0, sockets: 0, lastBatch: null, offsets: [], disagreeing: [], rtts: [], commands: [],
      left: null, dropCounted: false, counted: 0
    };
  }

  /** Aparelho que volta (mesma aba) ou, sem aba, a vaga livre do mesmo papel. 0 = sem vaga. */
  /** Conexões abertas do aparelho: contadas nos próprios sockets, nada deduzido. */
  private openCount(entry: Entry, dev: number): number {
    let open = 0;
    for (const binding of this.bindings.values()) if (binding.entry === entry && binding.dev === dev) open += 1;
    return open;
  }

  /** "Já estava conectada": um por aparelho. Não é entrada e não conta queda. */
  private portraits(entry: Entry): void {
    const open = new Map<number, { binding: Binding; count: number }>();
    for (const binding of this.bindings.values()) {
      if (binding.entry !== entry || binding.dev === 0) continue;
      const found = open.get(binding.dev);
      if (found) found.count += 1;
      else open.set(binding.dev, { binding, count: 1 });
    }
    for (const [dev, { binding, count }] of open) this.portrait(entry, binding, dev, count);
  }

  private portrait(entry: Entry, binding: Binding, dev: number, count: number): void {
    this.push(entry, { kind: KIND.join, dev, a: ROLE_CODE[binding.role], b: binding.websocket ? 1 : 0, c: count, d: 1 });
  }

  private deviceFor(entry: Entry, role: number, tab: number | null): number {
    for (const [dev, device] of entry.devices) {
      if (device.record.role !== role || device.record.tab !== tab) continue;
      if (tab !== null || device.sockets === 0) return dev;
    }
    if (entry.devices.size >= ROOM_LOG_LIMITS.devicesPerRoom) {
      entry.log.truncated = 1;
      return 0;
    }
    // Depois de uma troca de registro os números podem ter buracos
    const dev = Math.max(0, ...entry.devices.keys()) + 1;
    entry.devices.set(
      dev,
      this.newDevice({ dev, role, screen: null, tab, uses: null, w: null, h: null, os: null, osMajor: null, rttMs: null })
    );
    entry.log.screens = entry.devices.size;
    this.dirty.add(entry);
    return dev;
  }

  // --- fila ---

  private push(entry: Entry, input: NewEvent): boolean {
    if (!this.accepting) return false;
    if (!this.available()) {
      entry.lost += 1;
      this.dirty.add(entry);
      return false;
    }
    const fromScreen = input.kind >= KIND.pageOpen;
    if (input.ip !== undefined && !this.ipAllows(input.ip, 1)) {
      entry.log.truncated = 1;
      this.dirty.add(entry);
      return false;
    }
    if (!fromScreen && input.kind !== KIND.closed && entry.serverEvents >= ROOM_LOG_LIMITS.serverEventsPerRoom) {
      entry.log.truncated = 1;
      this.dirty.add(entry);
      return false;
    }
    if (!this.fits(entry, input.kind, fromScreen)) {
      entry.lost += 1;
      this.dirty.add(entry);
      return false;
    }

    const now = this.now();
    const event: LogEvent = {
      ...(input.batch === undefined ? {} : { batch: input.batch }),
      t: Math.round((input.t ?? now) - entry.log.startedMs),
      dev: input.dev ?? 0,
      kind: input.kind,
      rev: input.rev ?? null,
      a: input.a ?? null,
      b: input.b ?? null,
      c: input.c ?? null,
      d: input.d ?? null
    };
    if (fromScreen) entry.screenEvents += 1;
    else entry.serverEvents += 1;
    entry.log.events += 1;
    entry.log.lastMs = now;
    if (isPointer(input.kind)) this.pointerQueued += 1;
    this.queue.push({ entry, event });
    entry.queued += 1;
    if (fromScreen) this.screenQueued += 1;
    this.dirty.add(entry);
    if (this.entries.get(entry.log.code) === entry) {
      this.entries.delete(entry.log.code);
      this.entries.set(entry.log.code, entry);
    }
    return true;
  }

  /** Teto da sala, das telas e da fila; antes de recusar, saem mouse e rolagem. */
  private fits(entry: Entry, kind: number, fromScreen: boolean): boolean {
    const { queue, roomShare, screenShare } = ROOM_LOG_LIMITS;
    if (entry.queued >= queue * roomShare) return this.makeRoom(kind, entry);
    if (fromScreen && this.screenQueued >= queue * screenShare) return this.makeRoom(kind);
    return this.queue.length + (this.delivery?.size ?? 0) < queue || this.makeRoom(kind);
  }

  /** Fila cheia: mouse e rolagem saem primeiro. */
  private makeRoom(incoming: number, only?: Entry): boolean {
    if (isPointer(incoming) || this.pointerQueued === 0) return false;
    const index = this.queue.findIndex((q) => isPointer(q.event.kind) && (!only || q.entry === only));
    if (index < 0) return false;
    const [removed] = this.queue.splice(index, 1);
    this.pointerQueued -= 1;
    this.screenQueued -= 1;
    removed!.entry.queued -= 1;
    removed!.entry.lost += 1;
    removed!.entry.log.events -= 1;
    return true;
  }

  /** As telas param na fatia delas; comando, voto e estado usam o que sobra. */
  private ipAllows(ip: string, count: number, fromScreen = false): boolean {
    const day = Math.floor(this.now() / 86_400_000);
    let use = this.ipUse.get(ip);
    if (!use || use.day !== day) {
      if (this.ipUse.size >= ROOM_LOG_LIMITS.ips) {
        const oldest = this.ipUse.keys().next().value;
        if (oldest !== undefined) this.ipUse.delete(oldest);
      }
      use = { day, count: 0, screen: 0 };
      this.ipUse.set(ip, use);
    }
    const { eventsPerIpPerDay, ipScreenShare } = ROOM_LOG_LIMITS;
    if (use.count + count > eventsPerIpPerDay) return false;
    if (fromScreen && use.screen + count > eventsPerIpPerDay * ipScreenShare) return false;
    use.count += count;
    if (fromScreen) use.screen += count;
    return true;
  }

  // --- o que o servidor conta ---

  roomCreated(code: string, sessionId: number | null, ip = ''): void {
    this.entries.delete(code);
    this.pending.delete(code);
    if (this.pending.size >= ROOM_LOG_LIMITS.pendingRooms) {
      this.pending.delete(this.pending.keys().next().value!);
    }
    this.pending.set(code, { sessionId, ip, at: this.now() });
  }

  /** Sala religada depois de um reinício; só registra se já havia histórico. */
  roomRestored(code: string): void {
    const entry = this.entries.get(code);
    if (entry) this.push(entry, { kind: KIND.restart });
  }

  roomClosed(code: string): void {
    this.pending.delete(code);
    const entry = this.entries.get(code);
    if (!entry) return;
    this.entries.delete(code);
    if (entry.log.events === 0) return;
    if (this.push(entry, { kind: KIND.closed })) entry.log.endedMs = this.now();
  }

  state(code: string, rev: number, snapshot: CompactableState & { timerMs: number; intervalMs: number; intervalConfiguredMs: number }): void {
    // Estado inicial de sala sem histórico não abre registro
    if (rev === 0 && !this.entries.has(code)) return;
    const entry = this.entryFor(code);
    if (rev === entry.lastRev) return;
    entry.lastRev = rev;
    entry.sentAt.set(rev, this.now());
    if (entry.sentAt.size > 300) entry.sentAt.delete(entry.sentAt.keys().next().value!);
    if (snapshot.phase === 'revealed' && entry.lastPhase !== 'revealed') entry.log.decisions += 1;
    entry.lastPhase = snapshot.phase;
    const recorded = this.push(entry, {
      kind: KIND.state,
      ip: entry.ip,
      rev,
      a: packState(snapshot),
      b: Math.round(snapshot.timerMs),
      c: Math.round(snapshot.intervalMs),
      d: Math.round(snapshot.intervalConfiguredMs)
    });
    // não gravado (pausa ou limite): a próxima entrada tenta de novo
    if (!recorded) entry.lastRev = -1;
  }

  linksRotated(code: string): void {
    const entry = this.entryFor(code);
    this.push(entry, { kind: KIND.linksRotated, ip: entry.ip });
  }

  join(socketId: string, code: string, role: RoleName, tab: number | null, websocket: boolean, ip = '', sentAt: number | null = null): void {
    if (this.bindings.has(socketId)) this.leave(socketId, 'reregister', 0);
    const entry = this.entryFor(code);
    const dev = this.deviceFor(entry, ROLE_CODE[role], tab);
    const device = entry.devices.get(dev);
    if (device) {
      this.arrive(entry, device);
      if (sentAt !== null) this.clockBase(device, this.now() - sentAt, null);
    }
    entry.ip = ip;
    entry.sockets += 1;
    const binding: Binding = { code, role, entry, dev, ip, tokens: ROOM_LOG_LIMITS.batchBurst, tokensAt: this.now(), websocket };
    this.bindings.set(socketId, binding);
    this.push(entry, { kind: KIND.join, ip, dev, a: ROLE_CODE[role], b: websocket ? 1 : 0, c: this.openCount(entry, dev), d: 0 });
    // a sala em que ninguém mexeu também tem estado, e é o que a tela está mostrando
    if (entry.lastRev < 0) {
      const current = this.options.stateOf?.(code);
      if (current) this.state(code, current.rev, current.snapshot);
    }
  }

  /**
   * Conexão que chega num aparelho. É queda se a mesma aba volta com a anterior
   * ainda aberta, ou depois de sair sem pedir. Sem aba não dá para distinguir um
   * recarregar de uma volta, então só a falta de sinal conta.
   */
  private arrive(entry: Entry, device: Device): void {
    const known = device.record.tab !== null;
    const open = known && device.sockets > 0;
    const back = device.left === 'silent' || (known && device.left === 'closed');
    device.sockets += 1;
    device.left = null;
    device.counted = open ? device.counted + 1 : 0;
    device.dropCounted = open || back;
    if (open || back) this.countDrop(entry, device, 1);
  }

  /** Toda queda é de um aparelho e da sala ao mesmo tempo. */
  private countDrop(entry: Entry, device: Device, change: number): void {
    if (this.stopped) return;
    device.drops += change;
    entry.log.drops += change;
  }

  leave(socketId: string, reason: string, silentMs: number): void {
    const binding = this.bindings.get(socketId);
    if (!binding) return;
    this.bindings.delete(socketId);
    const entry = this.entries.get(binding.code);
    if (entry !== binding.entry) return;
    entry.sockets = Math.max(0, entry.sockets - 1);
    entry.ip = binding.ip;
    const code = LEAVE_REASON[reason] ?? 0;
    const device = entry.devices.get(binding.dev);
    if (device) {
      device.sockets = Math.max(0, device.sockets - 1);
      if (device.sockets === 0) {
        device.left = reason === 'ping timeout' ? 'silent' : reason.startsWith('transport') ? 'closed' : null;
        device.counted = 0;
      } else if (device.counted > 0) {
        device.counted -= 1;
      } else if (reason === 'ping timeout') {
        this.countDrop(entry, device, 1);
      }
    }
    this.push(entry, {
      kind: KIND.leave,
      ip: binding.ip,
      dev: binding.dev,
      a: ROLE_CODE[binding.role],
      b: Math.max(0, Math.round(silentMs)),
      c: code,
      d: this.openCount(entry, binding.dev)
    });
  }

  refused(code: string, role: RoleName, reason: keyof typeof REFUSAL, ip: string): void {
    const entry = this.entryFor(code);
    if (entry.refusals >= ROOM_LOG_LIMITS.refusalsPerRoom) return;
    entry.refusals += 1;
    this.push(entry, { kind: KIND.refused, ip, a: ROLE_CODE[role], b: REFUSAL[reason] });
  }

  /** `rev` é o número depois do comando; nulo = não mudou nada. */
  command(
    socketId: string,
    code: string,
    command: CommandName,
    value: number | null,
    result: string,
    rev: number | null,
    ip: string
  ): void {
    const entry = this.entryFor(code);
    entry.ip = ip;
    const binding = this.bindings.get(socketId);
    const dev = binding?.entry === entry ? binding.dev : 0;
    const device = entry.devices.get(dev);
    if (device) {
      device.commands.push(this.now());
      if (device.commands.length > CLOCK_WINDOW) device.commands.shift();
    }
    for (const other of entry.devices.values()) {
      if (other.left !== 'silent') continue;
      other.left = null;
      this.countDrop(entry, other, 1);
    }
    this.push(entry, { kind: KIND.command, ip, dev, rev, a: COMMAND[command], b: value, c: RESULT[result] ?? RESULT.invalid_payload });
  }

  // --- o que a tela conta ---

  batch(socketId: string, input: unknown, ip: string): BatchAck {
    const binding = this.bindings.get(socketId);
    if (!binding) return { error: 'not_authorised' };
    if (!this.accepting) return { error: 'recording_off' };
    if (!this.available()) return { error: 'unavailable' };

    const now = this.now();
    binding.tokens = Math.min(
      ROOM_LOG_LIMITS.batchBurst,
      binding.tokens + ((now - binding.tokensAt) / 1000) * ROOM_LOG_LIMITS.batchPerSecond
    );
    binding.tokensAt = now;
    if (binding.tokens < 1) return { error: 'rate_limited' };
    binding.tokens -= 1;

    const batch = parseScreenBatch(input, binding.role);
    if (!batch) return { error: 'invalid_payload' };

    const entry = this.entryFor(binding.code);
    binding.ip = ip;
    entry.ip = ip;
    const was = binding.entry === entry ? binding.dev : 0;
    if (binding.entry !== entry) {
      binding.entry = entry;
      entry.sockets += 1;
      binding.dev = this.bindDevice(entry, 0, ROLE_CODE[binding.role], batch.tab);
    } else if (entry.devices.get(binding.dev)?.record.tab !== batch.tab) {
      binding.dev = this.bindDevice(entry, binding.dev, ROLE_CODE[binding.role], batch.tab);
    }
    if (binding.dev !== was && was !== 0) {
      this.push(entry, { kind: KIND.leave, dev: was, a: ROLE_CODE[binding.role], b: 0, c: LEAVE_REASON.reregister, d: this.openCount(entry, was) });
    }
    if (binding.dev !== was && binding.dev !== 0) this.portrait(entry, binding, binding.dev, this.openCount(entry, binding.dev));
    const device = entry.devices.get(binding.dev);
    if (!device) return { error: 'limit' };
    if (device.lastBatch !== null && batch.n <= device.lastBatch) return { ok: true };

    const count = batch.events.length;
    if (
      device.events + count > ROOM_LOG_LIMITS.eventsPerDevice ||
      entry.screenEvents + count > ROOM_LOG_LIMITS.screenEventsPerRoom ||
      !this.ipAllows(ip, count, true)
    ) {
      entry.log.truncated = 1;
      this.dirty.add(entry);
      return { error: 'limit' };
    }
    device.lastBatch = batch.n;

    const base = this.clockBase(device, now - batch.s, batch.rtt);
    const record = device.record;
    record.os = batch.os ?? record.os;
    record.osMajor = batch.osv ?? record.osMajor;
    record.rttMs = device.rtts.length > 0 ? Math.min(...device.rtts) : record.rttMs;
    for (const event of batch.events) {
      if (event.kind === KIND.screenLost) entry.log.truncated = 1;
      if (event.kind === KIND.pageOpen) this.pageOpen(entry, device, binding.role, event);
      const t = this.eventTime(entry, device, event, batch.s - event.age + base, now);
      const { kind, rev, a, b, c, d } = event;
      if (this.push(entry, { kind, t, dev: record.dev, batch: batch.n, rev, a, b, c, d })) device.events += 1;
    }
    this.dirty.add(entry);
    return { ok: true };
  }

  /** A aba só chega no primeiro lote: junta com o aparelho já conhecido, se houver. */
  private bindDevice(entry: Entry, current: number, role: number, tab: number): number {
    const provisional = entry.devices.get(current);
    let known = 0;
    for (const [dev, device] of entry.devices) {
      if (device.record.role === role && device.record.tab === tab) known = dev;
    }
    if (!known && provisional && provisional.record.tab === null) {
      provisional.record.tab = tab;
      this.dirty.add(entry);
      return current;
    }
    const next = known || this.deviceFor(entry, role, tab);
    if (next === 0) return 0;
    if (provisional) provisional.sockets = Math.max(0, provisional.sockets - 1);
    this.arrive(entry, entry.devices.get(next)!);
    return next;
  }

  private pageOpen(entry: Entry, device: Device, role: RoleName, event: ScreenEvent): void {
    Object.assign(device.record, { screen: event.a, uses: event.b, w: event.c, h: event.d });
    // Página recarregada não é queda. Só o primeiro "abriu" depois do registro
    // desconta, e não o de uma página que já caiu ou já o tinha entregue (rev 1).
    if (device.dropCounted && event.rev !== 1) this.countDrop(entry, device, -1);
    device.dropCounted = false;
    if (role === 'admin' && event.b !== null && entry.log.firstUse === null) {
      entry.log.firstUse = event.b === 0 ? 1 : 0;
    }
  }

  /**
   * Quanto somar à hora do aparelho: o menor (chegada − envio) recente menos
   * metade da menor ida e volta. A base só troca depois de três lotes seguidos
   * discordando em mais de 2 s.
   */
  private clockBase(device: Device, sample: number, rtt: number | null): number {
    if (rtt !== null) {
      device.rtts.push(rtt);
      if (device.rtts.length > CLOCK_WINDOW) device.rtts.shift();
    }
    const current = device.offsets.length > 0 ? Math.min(...device.offsets) : null;
    // Amostra menor é sempre melhor: só a rede atrasa, nunca adianta
    if (current === null || sample <= current + CLOCK_TOLERANCE_MS) {
      device.disagreeing = [];
      if (current !== null && sample < current - CLOCK_TOLERANCE_MS) device.offsets = [];
      device.offsets.push(sample);
      if (device.offsets.length > CLOCK_WINDOW) device.offsets.shift();
    } else if (rtt === null || rtt <= CLOCK_TOLERANCE_MS) {
      // Maior é atraso até prova em contrário (ida e volta lenta nem entra na conta)
      device.disagreeing.push(sample);
      if (device.disagreeing.length >= CLOCK_CONFIRMATIONS) {
        device.offsets = device.disagreeing;
        device.disagreeing = [];
      }
    }
    const half = device.rtts.length > 0 ? Math.min(...device.rtts) / 2 : 0;
    return Math.min(...device.offsets) - half;
  }

  private eventTime(entry: Entry, device: Device, event: ScreenEvent, estimate: number, now: number): number {
    let t = Math.min(estimate, now);
    t = Math.max(t, now - BATCH_LIMITS.maxSkewMs - event.age);
    // A tela não mostra antes de o servidor enviar
    if (event.kind === KIND.shown && event.rev !== null) {
      const sent = entry.sentAt.get(event.rev);
      if (sent !== undefined) t = Math.max(t, sent);
    }
    // O toque não aparece depois do comando que ele gerou (dentro do erro do relógio)
    if (event.kind === KIND.touch) {
      const margin = device.rtts.length > 0 ? Math.min(...device.rtts) / 2 + 20 : 100;
      const command = device.commands.find((at) => at <= t && t - at <= margin);
      // 1 ms antes: quem ordena por hora vê o toque antes do comando
      if (command !== undefined) t = command - 1;
    }
    return t;
  }

  // --- leitura (pelo gravador, com prazo) ---

  private read<T>(request: LogOp): Promise<T> {
    return this.channel.request<T>(request, ROOM_LOG_LIMITS.readTimeoutMs);
  }

  private isLive(id: number): boolean {
    for (const binding of this.bindings.values()) {
      if (binding.entry.log.id === id) return true;
    }
    return false;
  }

  async list(filter: ListFilter) {
    const { rooms, since } = await this.read<{ rooms: LogRoom[]; since: number | null }>({ op: 'list', filter });
    return {
      rooms: rooms.map((room) => ({ ...room, live: this.isLive(room.id as number) })),
      next: rooms.length === filter.limit ? (rooms.at(-1)!.id as number) : null,
      recording: this.recording,
      reason: this.reason,
      since
    };
  }

  async detail(id: number) {
    const found = await this.read<{ room: LogRoom; devices: Array<LogDevice & { drops: number }> } | null>({
      op: 'detail',
      id
    });
    if (!found) return null;
    // Sem aba não dá para distinguir recarregar de voltar: só a falta de sinal é contada
    const devices = found.devices.map((device) => ({ ...device, dropsKnown: device.tab !== null }));
    return { room: { ...found.room, live: this.isLive(id) }, devices };
  }

  async page(id: number, after: number, limit: number) {
    const events = await this.read<EventTuple[] | null>({ op: 'page', id, after, limit });
    if (!events) return null;
    return { events, next: events.length === limit ? events.at(-1)![0] : null, live: this.isLive(id) };
  }
}
