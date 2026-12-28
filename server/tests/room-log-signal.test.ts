// Publicação com o processo de verdade: no SIGTERM o que falta é gravado e o
// processo sai; árbitro e display voltam sozinhos depois do reinício.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children: ChildProcess[] = [];
const sockets: Socket[] = [];
const dirs: string[] = [];

afterEach(() => {
  sockets.splice(0).forEach((s) => s.disconnect());
  children.splice(0).forEach((c) => c.kill('SIGKILL'));
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createNetServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

async function start(port: number, dir: string, roomLog: 'on' | 'off') {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(port),
      ROOM_LOG: roomLog,
      ANALYTICS_DB_PATH: path.join(dir, 'analytics.db'),
      TELEMETRY_ENABLED: 'false',
      GEO_ENABLED: 'false',
      LOG_LEVEL: 'silent'
    },
    stdio: 'ignore'
  });
  children.push(child);
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.once('exit', (code, signal) => resolve({ code, signal }))
  );
  await expect
    .poll(async () => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false), { timeout: 15_000 })
    .toBe(true);
  return { child, exited };
}

/** Tela como a de verdade: reconecta sozinha e se registra a cada conexão. */
function screen(port: number, registration: Record<string, unknown>) {
  const socket = ioClient(`http://127.0.0.1:${port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnectionDelay: 100,
    reconnectionDelayMax: 300
  });
  sockets.push(socket);
  const seen = { registrations: 0, disconnects: [] as string[] };
  socket.on('connect', () => {
    socket.emit('client:register', registration, (ack: { ok?: true }) => {
      if (ack.ok) seen.registrations += 1;
    });
  });
  socket.on('disconnect', (reason) => seen.disconnects.push(reason));
  return { socket, seen };
}

async function scenario(roomLog: 'on' | 'off') {
  const dir = mkdtempSync(path.join(tmpdir(), 'rl-signal-'));
  dirs.push(dir);
  const port = await freePort();
  const first = await start(port, dir, roomLog);
  const room = (await (
    await fetch(`http://127.0.0.1:${port}/rooms`, { method: 'POST' })
  ).json()) as { roomId: string; adminPin: string; joinQRCodes: { left: { token: string } } };
  const referee = screen(port, { role: 'left', roomId: room.roomId, token: room.joinQRCodes.left.token });
  const display = screen(port, { role: 'display', roomId: room.roomId, pin: room.adminPin });
  await expect.poll(() => referee.seen.registrations + display.seen.registrations, { timeout: 5000 }).toBe(2);
  await referee.socket.emitWithAck('ref:vote', { vote: 'white' });
  return { dir, port, first, room, referee, display };
}

describe('desligamento por sinal', () => {
  it.each(['SIGTERM', 'SIGINT'] as const)(
    '%s: grava o que falta, sai em menos de 2 s e as telas voltam sozinhas',
    async (signal) => {
      const { dir, port, first, room, referee, display } = await scenario('on');
      const at = performance.now();
      first.child.kill(signal);
      expect(await first.exited).toEqual({ code: 0, signal: null });
      expect(performance.now() - at).toBeLessThan(2000);

      const db = new Database(path.join(dir, 'room-log.db'), { readonly: true });
      const commands = db
        .prepare('SELECT COUNT(*) AS n FROM room_log_event e JOIN room_log l ON l.id = e.log_id WHERE l.room_code = ? AND e.kind = 2')
        .get(room.roomId) as { n: number };
      db.close();
      expect(commands.n).toBe(1);

      await start(port, dir, 'on');
      await expect.poll(() => referee.seen.registrations + display.seen.registrations, { timeout: 10_000 }).toBe(4);
      // fecho abrupto, como hoje: nunca "o servidor desconectou você"
      expect([...referee.seen.disconnects, ...display.seen.disconnects]).not.toContain('io server disconnect');
      expect(await referee.socket.emitWithAck('ref:vote', { vote: 'red' })).toEqual({ ok: true });
    },
    60_000
  );

  it('com o histórico desligado o sinal é tratado como hoje', async () => {
    const { first } = await scenario('off');
    first.child.kill('SIGTERM');
    expect(await first.exited).toEqual({ code: null, signal: 'SIGTERM' });
  }, 60_000);
});
