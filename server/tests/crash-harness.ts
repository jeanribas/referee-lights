// Roda num processo à parte (se o gravador levar o servidor junto, só ele cai):
// árbitro votando sem parar enquanto o gravador é morto no meio de gravações
// grandes, esperando trava do banco e por queda nativa.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { io as ioClient } from 'socket.io-client';

const dir = mkdtempSync(path.join(tmpdir(), 'rl-crash-'));
Object.assign(process.env, {
  ROOM_LOG: 'on',
  ANALYTICS_DB_PATH: path.join(dir, 'analytics.db'),
  TELEMETRY_ENABLED: 'false',
  GEO_ENABLED: 'false',
  LOG_LEVEL: 'silent'
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const { PROCESS_LIMITS } = await import('../src/room-log-process.js');
Object.assign(PROCESS_LIMITS, { restartsPerHour: 100, backoffMs: 0 });
const { createServer } = await import('../src/server.js');
const app = await createServer();
await app.listen({ port: 0, host: '127.0.0.1' });
const { port } = app.server.address() as { port: number };
const room = (await app.inject({ method: 'POST', url: '/rooms', payload: {} })).json() as {
  roomId: string;
  joinQRCodes: { left: { token: string } };
};
const referee = ioClient(`http://127.0.0.1:${port}`, { transports: ['websocket'] });
await new Promise<void>((r) => referee.once('connect', () => r()));
await referee.emitWithAck('client:register', { role: 'left', roomId: room.roomId, token: room.joinQRCodes.left.token });

let voting = true;
let votes = 0;
let failed = 0;
let slowest = 0;
const loop = (async () => {
  while (voting) {
    const at = performance.now();
    const ack = await referee
      .timeout(2000)
      .emitWithAck('ref:vote', { vote: votes % 2 ? 'red' : 'white' })
      .catch(() => ({}));
    slowest = Math.max(slowest, performance.now() - at);
    if (!(ack as { ok?: true }).ok) failed += 1;
    votes += 1;
    await sleep(40);
  }
})();

const log = app.roomLog!;
const channel = (log as unknown as { channel: import('../src/room-log-process.js').LogProcess }).channel;
const big = Array.from({ length: 40_000 }, (_, i) => ({ t: i, dev: 1, kind: 25, rev: null, a: 1, b: null, c: null, d: null }));
let writeId = 0;
const write = (events: typeof big) => {
  const entry = {
    id: null, code: 'BIGG', sessionId: null, startedMs: 1, lastMs: Date.now(), endedMs: null,
    events: 1, decisions: 0, screens: 0, firstUse: null, drops: 0, truncated: 0
  };
  channel
    .request({ op: 'write', token: { writer: 99, writeId: ++writeId }, writes: [{ room: entry, events, devices: [] }] }, 20_000)
    .catch(() => {});
};
await log.flush();

// no meio de uma gravação real grande
for (let i = 0; i < 4; i++) {
  write(big);
  write(big);
  await sleep(30 + i * 25);
  channel.restart();
  await sleep(300);
}
// esperando a trava de outro escritor
for (let i = 0; i < 4; i++) {
  const lock = new Database(path.join(dir, 'room-log.db'), { timeout: 5000 });
  lock.exec('BEGIN EXCLUSIVE');
  write(big.slice(0, 10));
  await sleep(250);
  channel.restart();
  await sleep(100);
  lock.exec('ROLLBACK');
  lock.close();
}
// queda nativa do gravador
let crashes = 0;
for (let i = 0; i < 3; i++) {
  write(big);
  await sleep(40);
  if (channel.pid) {
    process.kill(channel.pid, i % 2 ? 'SIGABRT' : 'SIGSEGV');
    crashes += 1;
  }
  await sleep(300);
}

await sleep(500);
const eventsNow = async () => {
  await log.flush();
  const found = (await log.list({ code: room.roomId, limit: 1 })).rooms[0];
  return found?.events ?? 0;
};
const before = await eventsNow();
await sleep(400);
const after = await eventsNow();
voting = false;
await loop;
process.stdout.write(`RESULT ${JSON.stringify({ votes, failed, slowest, crashes, before, after })}\n`);
referee.disconnect();
await app.close();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
