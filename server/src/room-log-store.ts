// Banco do histórico da sala (arquivo próprio, separado do resto). Só duas
// colunas de texto: o código da sala e `instance_id` (reservado, sempre nulo).
// Só roda dentro do processo do histórico: nada aqui está no caminho do voto.
import fs from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';

export interface LogRoom {
  id: number | null;
  code: string;
  sessionId: number | null;
  startedMs: number;
  lastMs: number;
  endedMs: number | null;
  events: number;
  decisions: number;
  screens: number;
  firstUse: number | null;
  drops: number;
  truncated: number;
}

export interface LogDevice {
  dev: number;
  role: number;
  screen: number | null;
  tab: number | null;
  uses: number | null;
  w: number | null;
  h: number | null;
  os: number | null;
  osMajor: number | null;
  rttMs: number | null;
}

/** Aparelho a gravar: `dev` é o número de quem grava; `dbDev`, o já dado pelo banco. */
export interface WriteDevice extends LogDevice {
  dbDev?: number | null;
  /** Quedas a somar às do aparelho. */
  drops?: number;
}

export interface LogEvent {
  t: number;
  dev: number;
  kind: number;
  rev: number | null;
  a: number | null;
  b: number | null;
  c: number | null;
  d: number | null;
  /** Número do lote da tela: reenvio depois de reinício não entra de novo. */
  batch?: number;
}

/** Em `room`, `decisions` e `drops` são o que somar; `events` e `screens` o banco calcula. */
export interface LogWrite {
  room: LogRoom;
  events: LogEvent[];
  devices: WriteDevice[];
}

/** Quem grava e o número da entrega: entrega repetida não grava de novo. */
export interface WriteToken {
  writer: number;
  writeId: number;
}

export interface WriteResult {
  id: number | null;
  /** Pares [número de quem gravou, número no banco]. */
  devices: Array<[number, number]>;
}

export interface OpenLog {
  room: LogRoom;
  devices: LogDevice[];
  serverEvents: number;
  screenEvents: number;
  deviceEvents: Map<number, number>;
}

export interface ListFilter {
  from?: number;
  to?: number;
  code?: string;
  first?: boolean;
  drops?: boolean;
  before?: number;
  limit: number;
}

/** Linha compacta: seq, t, dev, kind, rev, a, b, c, d. */
export type EventTuple = [number, number, number, number, number | null, number | null, number | null, number | null, number | null];

/** Primeiro `kind` que vem da tela (abaixo disso é do servidor). */
const FIRST_SCREEN_KIND = 20;
/** Fora do processo do voto, dá para esperar o outro escritor (menos que o prazo de 2 s). */
const BUSY_TIMEOUT_MS = 800;
/** Fatia da limpeza: o que se apaga, e o que se devolve ao disco, de cada vez. */
const PURGE_ROWS = 1000;
const VACUUM_PAGES = 256;

const ROOM_COLUMNS = `id, room_code AS code, session_id AS sessionId, started_ms AS startedMs, last_ms AS lastMs,
  ended_ms AS endedMs, events, decisions, screens, first_use AS firstUse, drops, truncated`;
const DEVICE_COLUMNS = 'dev, role, screen, tab, uses, w, h, os, os_major AS osMajor, rtt_ms AS rttMs';

export function isCorruption(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && (code.startsWith('SQLITE_CORRUPT') || code === 'SQLITE_NOTADB');
}

export class RoomLogStore {
  private db!: Database.Database;
  private inode = 0;

  constructor(
    private readonly file: string,
    private readonly busyTimeoutMs = BUSY_TIMEOUT_MS
  ) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      this.open();
    } catch (error) {
      if (!isCorruption(error)) throw error;
      this.moveAside();
      this.open();
    }
  }

  private open(): void {
    const db = new Database(this.file, { timeout: this.busyTimeoutMs });
    try {
      // auto_vacuum só vale se vier antes da primeira tabela
      db.pragma('auto_vacuum = INCREMENTAL');
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
      db.exec(`
        CREATE TABLE IF NOT EXISTS room_log (id INTEGER PRIMARY KEY AUTOINCREMENT, room_code TEXT NOT NULL,
          instance_id TEXT, session_id INTEGER, started_ms INTEGER NOT NULL, last_ms INTEGER NOT NULL,
          ended_ms INTEGER, events INTEGER DEFAULT 0, decisions INTEGER DEFAULT 0, screens INTEGER DEFAULT 0,
          first_use INTEGER, drops INTEGER DEFAULT 0, truncated INTEGER DEFAULT 0);
        CREATE INDEX IF NOT EXISTS idx_room_log_last ON room_log(last_ms);
        CREATE TABLE IF NOT EXISTS room_log_device (log_id INTEGER, dev INTEGER, role INTEGER, screen INTEGER,
          tab INTEGER, uses INTEGER, w INTEGER, h INTEGER, os INTEGER, os_major INTEGER, rtt_ms INTEGER,
          last_batch INTEGER, drops INTEGER DEFAULT 0, PRIMARY KEY(log_id, dev)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS room_log_writer (writer INTEGER PRIMARY KEY, write_id INTEGER, at_ms INTEGER);
        CREATE TABLE IF NOT EXISTS room_log_writer_device (writer INTEGER, log_id INTEGER, local INTEGER, dev INTEGER,
          PRIMARY KEY(writer, log_id, local)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS room_log_event (log_id INTEGER, seq INTEGER, t INTEGER, dev INTEGER,
          kind INTEGER, rev INTEGER, a INTEGER, b INTEGER, c INTEGER, d INTEGER,
          PRIMARY KEY(log_id, seq)) WITHOUT ROWID;
      `);
    } catch (error) {
      db.close();
      throw error;
    }
    this.db = db;
    this.inode = fs.statSync(this.file).ino;
  }

  /** Arquivo apagado ou trocado com o processo no ar: senão gravaria no vazio. */
  private ensureFile(): void {
    let inode = 0;
    try {
      inode = fs.statSync(this.file).ino;
    } catch {
      /* sumiu */
    }
    if (inode === this.inode && this.db.open) return;
    this.close();
    if (inode === 0) for (const suffix of ['-wal', '-shm']) fs.rmSync(this.file + suffix, { force: true });
    this.open();
  }

  /** Arquivo ilegível: guarda a última cópia ao lado e começa outro. */
  private moveAside(): void {
    const aside = `${this.file}.corrupt`;
    fs.rmSync(aside, { force: true });
    if (fs.existsSync(this.file)) fs.renameSync(this.file, aside);
    for (const suffix of ['-wal', '-shm']) fs.rmSync(this.file + suffix, { force: true });
  }

  /** Corrupção descoberta em uso. */
  recreate(): void {
    this.close();
    this.moveAside();
    this.open();
  }

  /**
   * Tudo numa transação. A sequência sai do banco, então duas instâncias no
   * mesmo arquivo não se atropelam. `room.id` só é atribuído depois do commit.
   */
  write(writes: LogWrite[], token?: WriteToken): WriteResult[] {
    this.ensureFile();
    const db = this.db;
    const byId = db.prepare('SELECT id FROM room_log WHERE id = ? AND room_code = ? AND started_ms = ?');
    const byStart = db.prepare('SELECT id FROM room_log WHERE room_code = ? AND started_ms = ?');
    const applied = db.prepare('SELECT write_id AS writeId FROM room_log_writer WHERE writer = ?');
    const remember = db.prepare('INSERT OR REPLACE INTO room_log_writer (writer, write_id, at_ms) VALUES (?, ?, ?)');
    const insertRoom = db.prepare(
      'INSERT INTO room_log (room_code, session_id, started_ms, last_ms) VALUES (@code, @sessionId, @startedMs, @lastMs)'
    );
    const updateRoom = db.prepare(
      `UPDATE room_log SET session_id = COALESCE(session_id, @sessionId), last_ms = max(last_ms, @lastMs),
        ended_ms = COALESCE(@endedMs, ended_ms), events = events + @inserted, decisions = decisions + @decisions,
        screens = (SELECT COUNT(*) FROM room_log_device WHERE log_id = @id), first_use = COALESCE(first_use, @firstUse),
        drops = max(0, drops + @drops), truncated = max(truncated, @truncated)
       WHERE id = @id`
    );
    const deviceRole = db.prepare(
      'SELECT role, last_batch AS lastBatch, drops FROM room_log_device WHERE log_id = ? AND dev = ?'
    );
    const deviceByTab = db.prepare('SELECT dev FROM room_log_device WHERE log_id = ? AND role = ? AND tab = ?');
    const lastDevice = db.prepare('SELECT COALESCE(MAX(dev), 0) AS dev FROM room_log_device WHERE log_id = ?');
    const upsertDevice = db.prepare(
      `INSERT OR REPLACE INTO room_log_device
        (log_id, dev, role, screen, tab, uses, w, h, os, os_major, rtt_ms, last_batch, drops)
       VALUES (@logId, @dev, @role, @screen, @tab, @uses, @w, @h, @os, @osMajor, @rttMs, @lastBatch, @drops)`
    );
    const lastSeq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM room_log_event WHERE log_id = ?');
    const insertEvent = db.prepare(
      `INSERT INTO room_log_event (log_id, seq, t, dev, kind, rev, a, b, c, d)
       VALUES (@logId, @seq, @t, @dev, @kind, @rev, @a, @b, @c, @d)`
    );

    const find = (room: LogRoom): number | null => {
      const row = (room.id === null ? undefined : byId.get(room.id, room.code, room.startedMs)) ??
        byStart.get(room.code, room.startedMs);
      return (row as { id: number } | undefined)?.id ?? null;
    };

    const apply = db.transaction((): WriteResult[] => {
      if (token && ((applied.get(token.writer) as { writeId: number } | undefined)?.writeId ?? 0) >= token.writeId) {
        // A resposta se perdeu: devolve também os números que o banco deu aos aparelhos
        const given = db.prepare('SELECT local, dev FROM room_log_writer_device WHERE writer = ? AND log_id = ?');
        return writes.map(({ room, devices }) => {
          const id = find(room);
          const rows = given.all(token.writer, id) as Array<{ local: number; dev: number }>;
          const known = new Map(rows.map((row) => [row.local, row.dev]));
          const map = devices.flatMap((d): Array<[number, number]> => {
            const dev = known.get(d.dev) ?? d.dbDev;
            return dev ? [[d.dev, dev]] : [];
          });
          return { id, devices: map };
        });
      }
      // Só a última entrega de cada um pode se repetir
      if (token) db.prepare('DELETE FROM room_log_writer_device WHERE writer = ?').run(token.writer);
      const results = writes.map(({ room, events, devices }) => {
        const id = find(room) ?? Number(insertRoom.run(room).lastInsertRowid);
        const map = new Map<number, number>();
        const lastBatch = new Map<number, number | null>();
        for (const device of devices) {
          const free = (dev: number) => {
            const row = deviceRole.get(id, dev) as { role: number } | undefined;
            return !row || row.role === device.role;
          };
          let dev = device.dbDev ?? null;
          if (dev !== null && !free(dev)) dev = null;
          if (dev === null && device.tab !== null) {
            dev = (deviceByTab.get(id, device.role, device.tab) as { dev: number } | undefined)?.dev ?? null;
          }
          if (dev === null) {
            dev = deviceRole.get(id, device.dev) ? (lastDevice.get(id) as { dev: number }).dev + 1 : device.dev;
          }
          const stored = deviceRole.get(id, dev) as { lastBatch: number | null; drops: number } | undefined;
          const before = stored?.lastBatch ?? null;
          const drops = Math.max(0, (stored?.drops ?? 0) + (device.drops ?? 0));
          map.set(device.dev, dev);
          if (token && dev !== device.dbDev) {
            db.prepare('INSERT OR REPLACE INTO room_log_writer_device (writer, log_id, local, dev) VALUES (?, ?, ?, ?)').run(
              token.writer,
              id,
              device.dev,
              dev
            );
          }
          lastBatch.set(dev, before);
          upsertDevice.run({ ...device, logId: id, dev, lastBatch: before, drops });
        }

        let seq = (lastSeq.get(id) as { seq: number }).seq;
        let inserted = 0;
        const newest = new Map<number, number>();
        for (const event of events) {
          const dev = map.get(event.dev) ?? event.dev;
          if (event.batch !== undefined) {
            const before = lastBatch.get(dev);
            if (before !== undefined && before !== null && event.batch <= before) continue;
            newest.set(dev, Math.max(event.batch, newest.get(dev) ?? 0));
          }
          insertEvent.run({ ...event, logId: id, seq: ++seq, dev });
          inserted += 1;
        }
        for (const [dev, batch] of newest) {
          db.prepare('UPDATE room_log_device SET last_batch = ? WHERE log_id = ? AND dev = ?').run(batch, id, dev);
        }
        updateRoom.run({ ...room, id, inserted });
        return { id, devices: [...map] };
      });
      if (token) remember.run(token.writer, token.writeId, Math.max(0, ...writes.map((w) => w.room.lastMs)));
      return results;
    });

    const results = apply.immediate();
    writes.forEach((write, index) => (write.room.id = results[index]!.id));
    return results;
  }

  /** Registros ainda abertos, para continuar depois de um reinício. */
  loadOpen(sinceMs: number): OpenLog[] {
    this.ensureFile();
    const rooms = this.db
      .prepare(`SELECT ${ROOM_COLUMNS} FROM room_log WHERE ended_ms IS NULL AND last_ms >= ? ORDER BY last_ms`)
      .all(sinceMs) as LogRoom[];
    const devices = this.db.prepare(`SELECT ${DEVICE_COLUMNS} FROM room_log_device WHERE log_id = ?`);
    const counts = this.db.prepare(
      `SELECT dev, kind >= ${FIRST_SCREEN_KIND} AS fromScreen, COUNT(*) AS n
       FROM room_log_event WHERE log_id = ? GROUP BY dev, fromScreen`
    );
    return rooms.map((room) => {
      const open: OpenLog = {
        room,
        devices: devices.all(room.id) as LogDevice[],
        serverEvents: 0,
        screenEvents: 0,
        deviceEvents: new Map()
      };
      for (const row of counts.all(room.id) as Array<{ dev: number; fromScreen: number; n: number }>) {
        if (row.fromScreen) {
          open.screenEvents += row.n;
          open.deviceEvents.set(row.dev, row.n);
        } else {
          open.serverEvents += row.n;
        }
      }
      return open;
    });
  }

  /**
   * Uma fatia da limpeza: vencidas (`beforeMs`) primeiro; depois, acima do limite
   * de tamanho, salas sem decisão antes das demais, da mais antiga para a mais
   * nova. `done` = a sala acabou de sair; `more` = ainda há o que apagar.
   */
  purgeStep(beforeMs: number | null, limitBytes: number): { more: boolean; done: boolean } {
    this.ensureFile();
    let victim =
      beforeMs === null
        ? undefined
        : (this.db.prepare('SELECT id FROM room_log WHERE last_ms < ? LIMIT 1').get(beforeMs) as { id: number } | undefined);
    if (!victim && this.usedBytes() > limitBytes) {
      victim = this.db.prepare('SELECT id FROM room_log ORDER BY decisions > 0, last_ms LIMIT 1').get() as
        | { id: number }
        | undefined;
    }
    if (!victim) return { more: false, done: false };
    const { id } = victim;
    const done = this.db.transaction(() => {
      this.db
        .prepare(
          `DELETE FROM room_log_event WHERE log_id = ?
           AND seq < (SELECT MIN(seq) FROM room_log_event WHERE log_id = ?) + ${PURGE_ROWS}`
        )
        .run(id, id);
      if (this.db.prepare('SELECT 1 FROM room_log_event WHERE log_id = ? LIMIT 1').get(id)) return false;
      this.db.prepare('DELETE FROM room_log_device WHERE log_id = ?').run(id);
      this.db.prepare('DELETE FROM room_log WHERE id = ?').run(id);
      return true;
    })();
    return { more: true, done };
  }

  /** Devolve uma fatia do espaço livre ao disco; `false` quando não há mais. */
  vacuumStep(): boolean {
    this.ensureFile();
    const free = () => this.db.pragma('freelist_count', { simple: true }) as number;
    const before = free();
    if (before === 0) return false;
    this.db.pragma(`incremental_vacuum(${VACUUM_PAGES})`);
    return free() < before;
  }

  /** O que não é sala e também tem prazo de guarda. */
  dropStale(beforeMs: number): void {
    this.ensureFile();
    // A cópia do arquivo corrompido também obedece ao prazo de guarda
    const aside = `${this.file}.corrupt`;
    if (fs.existsSync(aside) && fs.statSync(aside).mtimeMs < beforeMs) fs.rmSync(aside, { force: true });
    this.db.prepare('DELETE FROM room_log_writer WHERE at_ms < ?').run(beforeMs);
    this.db.prepare('DELETE FROM room_log_writer_device WHERE writer NOT IN (SELECT writer FROM room_log_writer)').run();
  }

  /** Limpeza inteira de uma vez (testes e scripts; o gravador usa as fatias). */
  prune(beforeMs: number): number {
    this.dropStale(beforeMs);
    return this.purgeAll(beforeMs, Number.MAX_SAFE_INTEGER);
  }

  enforceLimit(limitBytes: number): number {
    return this.purgeAll(null, limitBytes);
  }

  private purgeAll(beforeMs: number | null, limitBytes: number): number {
    let removed = 0;
    for (let step = this.purgeStep(beforeMs, limitBytes); step.more; step = this.purgeStep(beforeMs, limitBytes)) {
      if (step.done) removed += 1;
    }
    while (this.vacuumStep());
    return removed;
  }

  usedBytes(): number {
    const read = (name: string) => this.db.pragma(name, { simple: true }) as number;
    return (read('page_count') - read('freelist_count')) * read('page_size');
  }

  list(filter: ListFilter): LogRoom[] {
    this.ensureFile();
    const where: string[] = [];
    const params: Array<number | string> = [];
    const add = (sql: string, value?: number | string) => {
      where.push(sql);
      if (value !== undefined) params.push(value);
    };
    if (filter.from !== undefined) add('last_ms >= ?', filter.from);
    if (filter.to !== undefined) add('started_ms <= ?', filter.to);
    if (filter.code !== undefined) add('room_code = ?', filter.code);
    if (filter.first) add('first_use = 1');
    if (filter.drops) add('drops > 0');
    if (filter.before !== undefined) add('id < ?', filter.before);
    const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT ${ROOM_COLUMNS} FROM room_log ${clause} ORDER BY id DESC LIMIT ?`)
      .all(...params, filter.limit) as LogRoom[];
  }

  get(id: number): LogRoom | null {
    this.ensureFile();
    return (this.db.prepare(`SELECT ${ROOM_COLUMNS} FROM room_log WHERE id = ?`).get(id) as LogRoom) ?? null;
  }

  devices(id: number): Array<LogDevice & { drops: number }> {
    this.ensureFile();
    return this.db
      .prepare(`SELECT ${DEVICE_COLUMNS}, drops FROM room_log_device WHERE log_id = ? ORDER BY dev`)
      .all(id) as Array<LogDevice & { drops: number }>;
  }

  events(id: number, after: number, limit: number): EventTuple[] {
    this.ensureFile();
    return this.db
      .prepare(
        `SELECT seq, t, dev, kind, rev, a, b, c, d FROM room_log_event
         WHERE log_id = ? AND seq > ? ORDER BY seq LIMIT ?`
      )
      .raw()
      .all(id, after, limit) as EventTuple[];
  }

  /** Início do registro mais antigo (desde quando há dados). */
  oldestStartedMs(): number | null {
    this.ensureFile();
    const row = this.db.prepare('SELECT MIN(started_ms) AS ms FROM room_log').get() as { ms: number | null };
    return row.ms;
  }

  close(): void {
    if (this.db?.open) this.db.close();
  }
}
