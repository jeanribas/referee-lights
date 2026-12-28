// Ligação do histórico no servidor: cinco telas reais, envio sem registro,
// sala alheia, voto logo depois de lote recusado, reinício e (desligado)
// respostas idênticas às de sempre.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { io as ioClient, type Socket } from 'socket.io-client';

import { unpackState } from '../src/room-log-codes.js';
import { LogProcess } from '../src/room-log-process.js';

process.env.TELEMETRY_ENABLED = 'false';
process.env.GEO_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';
const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-wire-'));
process.env.ANALYTICS_DB_PATH = path.join(dataDir, 'analytics.db');

type App = Awaited<ReturnType<typeof import('../src/server.js')['createServer']>>;
type Role = 'admin' | 'display' | 'left' | 'center' | 'right';
type Client = Socket & { last?: { rev?: number; phase: string } };
interface Room {
  roomId: string;
  adminPin: string;
  joinQRCodes: Record<'left' | 'center' | 'right', { token: string }>;
}

let cfg: typeof import('../src/config.js')['config'];
let app: App | null = null;
let baseUrl = '';
const sockets: Client[] = [];
const ROLES: Role[] = ['admin', 'display', 'left', 'center', 'right'];
const logFile = path.join(dataDir, 'room-log.db');

async function start(on: boolean): Promise<void> {
  cfg.ROOM_LOG = on;
  const { createServer } = await import('../src/server.js');
  app = await createServer();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('sem endereço');
  baseUrl = `http://127.0.0.1:${addr.port}`;
}

async function stop(): Promise<void> {
  while (sockets.length) sockets.pop()?.disconnect();
  await app?.close();
  app = null;
}

const createRoom = async () => (await app!.inject({ method: 'POST', url: '/rooms', payload: {} })).json() as Room;

async function connect(): Promise<Client> {
  const socket = ioClient(baseUrl, { transports: ['websocket'], forceNew: true, reconnection: false }) as Client;
  sockets.push(socket);
  socket.on('state:update', (s) => (socket.last = s));
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  return socket;
}

const emitAck = (socket: Socket, event: string, ...args: unknown[]) =>
  socket.timeout(3000).emitWithAck(event, ...args) as Promise<unknown>;

const credentials = (role: Role, room: Room) =>
  role === 'admin' || role === 'display'
    ? { role, roomId: room.roomId, pin: room.adminPin }
    : { role, roomId: room.roomId, token: room.joinQRCodes[role].token };

async function register(role: Role, room: Room, extra: Record<string, unknown> = {}) {
  const socket = await connect();
  const ack = await emitAck(socket, 'client:register', { ...credentials(role, room), ...extra });
  return { socket, ack };
}

const batch = (n: number, e: unknown[], extra: Record<string, unknown> = {}) => ({ n, s: Date.now(), tab: 1234, e, ...extra });
const settle = () => new Promise((r) => setTimeout(r, 100));

/** Eventos gravados da sala, depois de o servidor fechar (que descarrega a fila). */
function stored(code: string) {
  const db = new Database(logFile, { readonly: true });
  try {
    return db
      .prepare(
        `SELECT e.kind, e.dev, e.rev, e.a, e.b, e.c, d.role, d.tab FROM room_log_event e
         JOIN room_log l ON l.id = e.log_id
         LEFT JOIN room_log_device d ON d.log_id = e.log_id AND d.dev = e.dev
         WHERE l.room_code = ? ORDER BY e.seq`
      )
      .all(code) as Array<{ kind: number; dev: number; rev: number | null; a: number; b: number; c: number; role: number | null; tab: number | null }>;
  } finally {
    db.close();
  }
}

beforeAll(async () => {
  cfg = (await import('../src/config.js')).config;
});
afterEach(stop);
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe('desligado', () => {
  it('respostas e estado exatamente como antes, sem arquivo e sem screen:log', async () => {
    const thread = vi.spyOn(LogProcess.prototype, 'request');
    await start(false);
    const room = await createRoom();
    for (const role of ROLES) {
      const { socket, ack } = await register(role, room);
      expect(ack).toEqual({ ok: true });
      await settle();
      expect(socket.last).not.toHaveProperty('rev');
    }
    const admin = sockets[0]!;
    await expect(admin.timeout(300).emitWithAck('screen:log', batch(1, [[25, 0]]))).rejects.toThrow();
    expect(await emitAck(admin, 'admin:ready')).toEqual({ ok: true });
    expect(existsSync(logFile)).toBe(false);
    // desligado, a thread nem é criada
    expect(thread).not.toHaveBeenCalled();
    expect(process.getActiveResourcesInfo()).not.toContain('ProcessWrap');
    thread.mockRestore();
  });
});

describe('ligado', () => {
  it('cinco telas: entrada, estado numerado, comandos, recusas, lotes e saída', async () => {
    await start(true);
    const room = await createRoom();
    const clients = {} as Record<Role, Client>;
    for (const role of ROLES) {
      const { socket, ack } = await register(role, room);
      expect(ack).toEqual({ ok: true, log: true });
      clients[role] = socket;
    }
    await settle();
    expect(clients.admin.last?.rev).toBeGreaterThan(0);

    expect(await emitAck(clients.left, 'ref:vote', { vote: 'white' })).toEqual({ ok: true });
    expect(await emitAck(clients.left, 'ref:vote', { vote: 'white' })).toEqual({ ok: true });
    expect(await emitAck(clients.center, 'ref:card', { card: 2 })).toEqual({ ok: true });
    expect(await emitAck(clients.right, 'ref:vote', { vote: 'white' })).toEqual({ ok: true });
    expect(await emitAck(clients.left, 'admin:ready')).toEqual({ error: 'not_authorised' });
    expect(await emitAck(clients.admin, 'timer:command', { action: 'set', seconds: 90 })).toEqual({ ok: true });
    expect(await emitAck(clients.admin, 'screen:log', batch(1, [[20, 5, null, 1, 0, 1280, 720]]))).toEqual({ ok: true });
    expect((await register('admin', room, { pin: '0000' })).ack).toEqual({ error: 'invalid_pin' });
    expect((await register('left', room, { token: 'x' })).ack).toEqual({ error: 'invalid_token' });
    await app!.inject({ method: 'POST', url: `/rooms/${room.roomId}/refresh-ref-tokens`, payload: { adminPin: room.adminPin } });
    // os árbitros com o link antigo são desconectados pelo servidor
    await settle();
    expect(clients.left.connected).toBe(false);
    await stop();

    const events = stored(room.roomId);
    const of = (kind: number) => events.filter((e) => e.kind === kind);
    expect(of(3).map((e) => e.a).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(of(1).length).toBeGreaterThan(5);
    // [comando, valor, resultado, teve efeito]
    expect(of(2).map((e) => [e.a, e.b, e.c, e.rev !== null])).toEqual([
      [1, 1, 0, true],
      [1, 1, 0, false],
      [2, 2, 0, true],
      [1, 1, 0, true],
      [3, null, 2, false],
      [9, 90_000, 0, true]
    ]);
    expect(of(5).map((e) => [e.a, e.b])).toEqual([[1, 1], [3, 2]]);
    expect(of(6)).toHaveLength(1);
    expect(of(20)).toMatchObject([{ role: 1, tab: 1234 }]);
    expect(of(4).filter((e) => e.a >= 3).map((e) => e.c)).toEqual([5, 5, 5]);
    expect(of(4)).toHaveLength(5);
  });

  it('troca de links no meio da tentativa: evento 6, votos limpos e saída pelo servidor, sem queda', async () => {
    await start(true);
    const room = await createRoom();
    const admin = (await register('admin', room)).socket;
    const left = (await register('left', room, { tab: 11 })).socket;
    const center = (await register('center', room)).socket;
    await emitAck(left, 'ref:vote', { vote: 'white' });
    await emitAck(center, 'ref:vote', { vote: 'red' });
    const gone = [left, center].map((s) => new Promise<string>((resolve) => s.once('disconnect', resolve)));
    await app!.inject({ method: 'POST', url: `/rooms/${room.roomId}/refresh-ref-tokens`, payload: { adminPin: room.adminPin } });
    expect(await Promise.all(gone)).toEqual(['io server disconnect', 'io server disconnect']);
    expect(admin.connected).toBe(true);
    await settle();
    await stop();

    const events = stored(room.roomId);
    const link = events.findIndex((e) => e.kind === 6);
    expect(link).toBeGreaterThan(-1);
    const votes = events.filter((e) => e.kind === 1).map((e) => unpackState(e.a).votes);
    expect(votes).toContainEqual({ left: 'white', center: 'red', right: null });
    expect(votes.at(-1)).toEqual({ left: null, center: null, right: null });
    const leaves = events.filter((e) => e.kind === 4 && (e.a === 3 || e.a === 4));
    expect(leaves.map((e) => e.c)).toEqual([5, 5]);
    const db = new Database(logFile, { readonly: true });
    expect(db.prepare('SELECT drops FROM room_log WHERE room_code = ?').get(room.roomId)).toEqual({ drops: 0 });
    db.close();
  });

  it.each([['texto', 'agora'], ['negativo', -1], ['fração', 1.5], ['enorme', 1e20], ['objeto', { $gt: 0 }], ['nulo', null]])(
    's inválido no client:register (%s) não impede a entrada nem o voto',
    async (_name, s) => {
      await start(true);
      const room = await createRoom();
      const { socket, ack } = await register('left', room, { s, tab: 3 });
      expect(ack).toMatchObject({ ok: true });
      expect(await emitAck(socket, 'ref:vote', { vote: 'white' })).toEqual({ ok: true });
    }
  );

  it('screen:log sem registro é recusado e nada entra', async () => {
    await start(true);
    const room = await createRoom();
    const anon = await connect();
    expect(await emitAck(anon, 'screen:log', batch(1, [[25, 0]]))).toEqual({ error: 'not_authorised' });
    anon.emit('screen:log', batch(1, [[25, 0]]), 'nao-e-funcao');
    anon.emit('screen:log', null);
    await settle();
    expect((await register('admin', room)).ack).toEqual({ ok: true, log: true });
    await stop();
    expect(stored(room.roomId).filter((e) => e.kind >= 20)).toEqual([]);
  });

  it('um socket não escreve em outra sala', async () => {
    await start(true);
    const mine = await createRoom();
    const other = await createRoom();
    const { socket } = await register('left', mine);
    await register('admin', other);
    expect(await emitAck(socket, 'screen:log', batch(1, [[25, 0, null, 1]], { roomId: other.roomId }))).toEqual({
      error: 'invalid_payload'
    });
    // lote válido vai para a sala do registro, mesmo com outra sala aberta ao lado
    expect(await emitAck(socket, 'screen:log', batch(2, [[25, 0, null, 1]]))).toEqual({ ok: true });
    await stop();
    expect(stored(other.roomId).filter((e) => e.kind >= 20)).toEqual([]);
    expect(stored(mine.roomId).filter((e) => e.kind >= 20)).toMatchObject([{ kind: 25, role: 3 }]);
  });

  it('voto aceito logo depois de lote recusado, inclusive em rajada', async () => {
    await start(true);
    const room = await createRoom();
    const { socket } = await register('left', room);
    const acks = await Promise.all(
      Array.from({ length: 12 }, (_, i) => emitAck(socket, 'screen:log', batch(i + 1, [[25, 0, null, 'x']])))
    );
    expect(acks).toContainEqual({ error: 'invalid_payload' });
    expect(acks).toContainEqual({ error: 'rate_limited' });
    expect(await emitAck(socket, 'ref:vote', { vote: 'white' })).toEqual({ ok: true });
  });

  it('reinício: a sala volta, o registro continua e marca o reinício', async () => {
    await start(true);
    const room = await createRoom();
    await register('admin', room);
    await stop();
    await start(true);
    expect((await register('admin', room, { tab: 77 })).ack).toEqual({ ok: true, log: true });
    await stop();
    const kinds = stored(room.roomId).map((e) => e.kind);
    expect(kinds).toEqual([3, 1, 4, 7, 3, 1, 4]);
  });
});

describe('sala sem árbitro', () => {
  it('o estado inicial é gravado quando a primeira tela entra, e de novo depois de um reinício', async () => {
    await start(true);
    const room = await createRoom();
    await register('admin', room);
    await register('display', room);
    await stop();
    await start(true);
    await register('display', room, { tab: 77 });
    await stop();
    const states = stored(room.roomId).filter((e) => e.kind === 1 || e.kind === 7);
    // um estado na primeira entrada (não um por tela) e outro depois do reinício
    expect(states.map((e) => [e.kind, e.rev])).toEqual([[1, 0], [7, null], [1, 0]]);
  });
});

describe('contagem gravada contra sockets de verdade', () => {
  it('queda, troca de aba e pausa', async () => {
    Object.assign(cfg, { MASTER_USER: 'u', MASTER_PASSWORD: 'local-only', MASTER_TOKEN_SECRET: 'local-only-x' });
    await start(true);
    const login = await app!.inject({ method: 'POST', url: '/master/auth', payload: { user: 'u', password: 'local-only' } });
    const headers = { authorization: `Bearer ${(login.json() as { token: string }).token}` };
    const get = async <T>(url: string) => (await app!.inject({ method: 'GET', url, headers })).json() as T;
    const record = (on: boolean) => app!.inject({ method: 'POST', url: '/master/rooms/recording', headers, payload: { on } });
    const room = await createRoom();
    const live = new Map<Client, { role: Role; tab: number }>();
    let seed = 11;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const someone = () => [...live.keys()][rand(live.size)]!;
    const screen = () => {
      const role = ROLES[rand(5)]!;
      return { role, tab: (ROLES.indexOf(role) + 1) * 10 + rand(2) };
    };
    const enter = async () => {
      const who = screen();
      const { socket, ack } = await register(who.role, room, { tab: who.tab });
      expect(ack).toMatchObject({ ok: true });
      live.set(socket, who);
    };

    async function compare() {
      await record(true);
      // o gravador descarrega a cada 2 s
      await new Promise((r) => setTimeout(r, 2200));
      const { rooms } = await get<{ rooms: Array<{ id: number }> }>(`/master/rooms?code=${room.roomId}`);
      const id = rooms[0]!.id;
      const { devices } = await get<{ devices: Array<{ dev: number; role: number; tab: number }> }>(`/master/rooms/${id}`);
      const { events } = await get<{ events: Array<Array<number>> }>(`/master/rooms/${id}/events?after=0`);
      const count = new Map<number, number>();
      for (const [, , dev, kind, , , , c, d] of events) {
        if (kind === 3) count.set(dev!, c!);
        else if (kind === 4) count.set(dev!, d!);
        else if (kind === 7 || kind === 10 || kind === 11) count.clear();
      }
      const got: Record<string, number> = {};
      for (const device of devices) {
        const open = count.get(device.dev) ?? 0;
        if (open) got[`${device.role}:${device.tab}`] = open;
      }
      const want: Record<string, number> = {};
      for (const who of live.values()) {
        const key = `${ROLES.indexOf(who.role) + 1}:${who.tab}`;
        want[key] = (want[key] ?? 0) + 1;
      }
      expect(got).toEqual(want);
    }

    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 40; i++) {
        const action = rand(100);
        if (live.size < 3 || (action < 40 && live.size < 14)) await enter();
        else if (action < 70) {
          const socket = someone();
          if (rand(2)) socket.disconnect();
          else socket.io.engine.close();
          live.delete(socket);
        } else if (action < 90) {
          // a mesma conexão troca de tela ou de aba
          const socket = someone();
          const who = screen();
          expect(await emitAck(socket, 'client:register', { ...credentials(who.role, room), tab: who.tab })).toMatchObject({ ok: true });
          live.set(socket, who);
        } else await record(action < 95);
      }
      // a última rodada compara no meio de uma pausa encerrada
      if (round === 2) {
        await record(false);
        live.keys().next().value!.disconnect();
        live.delete(live.keys().next().value!);
        await enter();
      }
      await compare();
    }
  }, 30_000);
});
