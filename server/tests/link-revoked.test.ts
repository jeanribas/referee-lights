// Troca de links com árbitros ligados: quem está com o código antigo é avisado
// (`ref:revoked`) e desconectado. Só árbitros, só daquela sala.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.TELEMETRY_ENABLED = 'false';
process.env.GEO_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';

const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-revoked-'));
process.env.ANALYTICS_DB_PATH = path.join(dataDir, 'analytics.db');

type App = Awaited<ReturnType<typeof import('../src/server.js')['createServer']>>;
type Judge = 'left' | 'center' | 'right';
interface Room {
  roomId: string;
  adminPin: string;
  joinQRCodes: Record<Judge, { token: string }>;
}
type Client = Socket & { events: string[]; connectedJudges?: Record<Judge, boolean> };

const JUDGES: Judge[] = ['left', 'center', 'right'];
let app: App;
let baseUrl = '';
const sockets: Socket[] = [];

async function createRoom(): Promise<Room> {
  return (await app.inject({ method: 'POST', url: '/rooms', payload: {} })).json() as Room;
}

async function register(role: string, room: Room, transport: 'websocket' | 'polling' = 'websocket'): Promise<Client> {
  const socket = ioClient(baseUrl, { transports: [transport], forceNew: true, reconnection: false }) as Client;
  sockets.push(socket);
  socket.events = [];
  socket.on('ref:revoked', () => socket.events.push('ref:revoked'));
  socket.on('disconnect', (reason) => socket.events.push(`disconnect:${reason}`));
  socket.on('state:update', (s: { connected: Record<Judge, boolean> }) => {
    socket.connectedJudges = s.connected;
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  const payload = JUDGES.includes(role as Judge)
    ? { role, roomId: room.roomId, token: room.joinQRCodes[role as Judge].token }
    : { role, roomId: room.roomId, pin: room.adminPin };
  expect(await socket.timeout(3000).emitWithAck('client:register', payload)).toMatchObject({ ok: true });
  return socket;
}

async function rotate(room: Room): Promise<Room> {
  const res = await app.inject({
    method: 'POST',
    url: `/rooms/${room.roomId}/refresh-ref-tokens`,
    payload: { adminPin: room.adminPin }
  });
  expect(res.statusCode).toBe(200);
  return res.json() as Room;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

beforeAll(async () => {
  const { createServer } = await import('../src/server.js');
  app = await createServer();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('troca de links com árbitros ligados', () => {
  it.each(['websocket', 'polling'] as const)('avisa e desconecta os três árbitros (%s)', async (transport) => {
    const room = await createRoom();
    const admin = await register('admin', room);
    const refs = await Promise.all(JUDGES.map((judge) => register(judge, room, transport)));
    await settle();
    expect(admin.connectedJudges).toEqual({ left: true, center: true, right: true });

    await rotate(room);
    await settle();

    for (const ref of refs) {
      expect(ref.events).toEqual(['ref:revoked', 'disconnect:io server disconnect']);
    }
    expect(admin.connectedJudges).toEqual({ left: false, center: false, right: false });
  });

  it('não derruba admin, display, outra sala nem recusas sem PIN', async () => {
    const room = await createRoom();
    const other = await createRoom();
    const bystanders = [
      await register('admin', room),
      await register('display', room),
      await register('left', other),
      await register('center', other),
      await register('admin', other)
    ];
    const left = await register('left', room);

    const denied = await app.inject({
      method: 'POST',
      url: `/rooms/${room.roomId}/refresh-ref-tokens`,
      payload: { adminPin: '0000' }
    });
    expect(denied.statusCode).toBe(403);
    await settle();
    expect(left.events).toEqual([]);

    await rotate(room);
    await settle();
    expect(left.connected).toBe(false);
    for (const socket of bystanders) {
      expect(socket.connected).toBe(true);
      expect(socket.events).toEqual([]);
    }
  });

  it('aparelho com o código novo entra, vota e não recebe aviso', async () => {
    const room = await createRoom();
    const admin = await register('admin', room);
    const old = await register('left', room);
    const fresh = await rotate(room);
    const next = await register('left', fresh);
    await settle();

    expect(old.connected).toBe(false);
    expect(next.events).toEqual([]);
    expect(admin.connectedJudges?.left).toBe(true);
    expect(await next.timeout(3000).emitWithAck('ref:vote', { vote: 'white' })).toEqual({ ok: true });
    // a saída do último aparelho apaga a luz: a contagem não ficou com o antigo
    next.disconnect();
    await settle();
    expect(admin.connectedJudges?.left).toBe(false);
  });

  it('duas trocas seguidas: cai quem entrou entre elas, o último código vale', async () => {
    const room = await createRoom();
    const first = await register('left', room);
    const second = await rotate(room);
    const between = await register('left', second);
    const third = await rotate(second);
    const last = await register('left', third);
    await settle();

    expect(first.connected).toBe(false);
    expect(between.events).toEqual(['ref:revoked', 'disconnect:io server disconnect']);
    expect(last.events).toEqual([]);
    expect(await last.timeout(3000).emitWithAck('ref:vote', { vote: 'white' })).toEqual({ ok: true });
  });

  it('dois aparelhos na mesma posição caem os dois e a luz apaga', async () => {
    const room = await createRoom();
    const admin = await register('admin', room);
    const phones = [await register('right', room), await register('right', room)];
    await rotate(room);
    await settle();
    for (const phone of phones) expect(phone.events).toContain('ref:revoked');
    expect(admin.connectedJudges?.right).toBe(false);
    const fresh = await rotate(room);
    const next = await register('right', fresh);
    await settle();
    next.disconnect();
    await settle();
    expect(admin.connectedJudges?.right).toBe(false);
  });
});
