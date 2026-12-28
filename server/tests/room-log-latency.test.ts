// O voto não sente o disco: gravação de 300 ms e limpeza de 40 salas grandes
// rodando, comparadas, voto a voto, com um servidor de histórico desligado no
// mesmo processo.
import { afterAll, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io as ioClient, type Socket } from 'socket.io-client';

import { RoomLogStore } from '../src/room-log-store.js';
import { RoomLog } from '../src/room-log.js';

process.env.TELEMETRY_ENABLED = 'false';
process.env.GEO_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';
process.env.MASTER_USER = 'test-user';
process.env.MASTER_PASSWORD = 'test-password';
process.env.MASTER_TOKEN_SECRET = 'test-secret';
const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-latency-'));
process.env.ANALYTICS_DB_PATH = path.join(dataDir, 'analytics.db');
RoomLog.defaults.childEnv = { ROOM_LOG_TEST_FAULT: 'slow' };
RoomLog.defaults.flushMs = 100;
RoomLog.defaults.childUrl = new URL('./fault-log-child.mjs', import.meta.url);

type App = Awaited<ReturnType<typeof import('../src/server.js')['createServer']>>;
const apps: App[] = [];
const sockets: Socket[] = [];

afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  for (const app of apps) await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function fill(file: string): void {
  const store = new RoomLogStore(file);
  const old = Date.now() - 31 * 86_400_000;
  const events = Array.from({ length: 21_600 }, (_, i) => ({ t: i, dev: 1, kind: 21, rev: i, a: 1, b: 2, c: 3, d: 0 }));
  for (let r = 0; r < 40; r++) {
    const room = {
      id: null, code: `R${r}`, sessionId: null, startedMs: old, lastMs: old + r, endedMs: old,
      events: 0, decisions: 1, screens: 0, firstUse: null, drops: 0, truncated: 0
    };
    store.write([{ room, events, devices: [] }]);
  }
  store.close();
}

async function start(on: boolean) {
  const { config } = await import('../src/config.js');
  config.ROOM_LOG = on;
  const { createServer } = await import('../src/server.js');
  const app = await createServer();
  apps.push(app);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('sem endereço');
  const room = (await app.inject({ method: 'POST', url: '/rooms', payload: {} })).json() as {
    roomId: string;
    joinQRCodes: { left: { token: string } };
  };
  // Várias conexões em rodízio, para não bater no limite de eventos por socket
  const voters: Socket[] = [];
  for (let i = 0; i < 20; i++) {
    const socket = ioClient(`http://127.0.0.1:${address.port}`, { transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
    await socket.emitWithAck('client:register', { role: 'left', roomId: room.roomId, token: room.joinQRCodes.left.token });
    voters.push(socket);
  }
  let vote = 0;
  return {
    app,
    async vote(): Promise<number> {
      const socket = voters[vote % voters.length]!;
      const value = vote++ % 2 ? 'red' : 'white';
      const at = performance.now();
      const ack = (await socket.emitWithAck('ref:vote', { vote: value })) as { ok?: true };
      const elapsed = performance.now() - at;
      expect(ack).toEqual({ ok: true });
      return elapsed;
    }
  };
}

const pct = (list: number[], p: number) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * p)]!;
const summary = (list: number[]) =>
  [0.5, 0.95, 0.99, 1].map((p) => `${p === 1 ? 'máx' : `p${p * 100}`}=${pct(list, p).toFixed(2)}`).join(' ');

it('o voto sai no mesmo tempo com o disco lento e a limpeza rodando', async () => {
  fill(path.join(dataDir, 'room-log.db'));
  const off = await start(false);
  const on = await start(true);
  const token = (
    await on.app.inject({ method: 'POST', url: '/master/auth', payload: { user: 'test-user', password: 'test-password' } })
  ).json().token as string;
  const oldRooms = async () => {
    const res = await on.app.inject({
      method: 'GET',
      url: `/master/rooms?to=${Date.now() - 30 * 86_400_000}&limit=100`,
      headers: { authorization: `Bearer ${token}` }
    });
    return (res.json() as { rooms: unknown[] }).rooms.length;
  };
  const before = await oldRooms();
  expect(before).toBeGreaterThan(20);

  const times = { off: [] as number[], on: [] as number[] };
  let stall = 0;
  let last = performance.now();
  const clock = setInterval(() => {
    const at = performance.now();
    stall = Math.max(stall, at - last);
    last = at;
  }, 2);
  let left = before;
  const poll = setInterval(() => void oldRooms().then((n) => (left = n)), 250);
  const started = performance.now();
  for (let i = 0; left > 0 && performance.now() - started < 60_000; i++) {
    const order = i % 2 ? (['on', 'off'] as const) : (['off', 'on'] as const);
    for (const which of order) times[which].push(await (which === 'on' ? on : off).vote());
    await new Promise((r) => setTimeout(r, 4));
  }
  clearInterval(clock);
  clearInterval(poll);

  process.stderr.write(
    `\nvoto (ms), ${times.on.length} de cada, durante ${((performance.now() - started) / 1000).toFixed(1)} s de limpeza de ${before} salas, gravação de 300 ms\n` +
      `  desligado: ${summary(times.off)}\n  ligado:    ${summary(times.on)}\n  maior parada do processo: ${stall.toFixed(0)} ms\n`
  );
  expect(left).toBe(0);
  // houve gravação lenta durante a medição
  expect(existsSync(path.join(dataDir, 'fault-slow'))).toBe(true);
  expect(times.on.length).toBeGreaterThan(100);
  expect(pct(times.on, 0.5) - pct(times.off, 0.5)).toBeLessThan(5);
  expect(pct(times.on, 0.95) - pct(times.off, 0.95)).toBeLessThan(20);
  expect(stall).toBeLessThan(200);
}, 120_000);
