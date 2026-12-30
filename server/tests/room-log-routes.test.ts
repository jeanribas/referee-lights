// Rotas de leitura do histórico: acesso, entrada, paginação e varredura do
// banco e das respostas atrás de credencial, IP e user-agent.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { io as ioClient, type Socket } from 'socket.io-client';

import { RoomLog } from '../src/room-log.js';
import { LogProcess } from '../src/room-log-process.js';

process.env.TELEMETRY_ENABLED = 'false';
process.env.GEO_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';
process.env.MASTER_USER = 'test-user';
process.env.MASTER_PASSWORD = 'test-password';
process.env.MASTER_TOKEN_SECRET = 'test-secret';
process.env.TRUST_PROXY_HOPS = '1';
process.env.ROOM_LOG = 'on';
const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-routes-'));
process.env.ANALYTICS_DB_PATH = path.join(dataDir, 'analytics.db');
RoomLog.defaults.flushMs = 20;

type App = Awaited<ReturnType<typeof import('../src/server.js')['createServer']>>;
interface Room {
  roomId: string;
  adminPin: string;
  joinQRCodes: Record<'left' | 'center' | 'right', { token: string }>;
}

const CLIENT_IP = '203.0.113.77';
const USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) RLTestAgent';
const sockets: Socket[] = [];
let app: App;
let cfg: typeof import('../src/config.js')['config'];
let baseUrl = '';
let token = '';
let first: Room;
let second: Room;
const responses: string[] = [];

async function register(payload: Record<string, unknown>) {
  const socket = ioClient(baseUrl, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { 'x-forwarded-for': CLIENT_IP, 'user-agent': USER_AGENT }
  });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });
  await socket.timeout(3000).emitWithAck('client:register', payload);
  return socket;
}

const bearer = (value: string) => ({ authorization: `Bearer ${value}` });

async function get(url: string, auth = token) {
  const res = await app.inject({ method: 'GET', url, headers: bearer(auth) });
  responses.push(res.body);
  return res;
}

const madeRooms: string[] = [];
const createRoom = async () => {
  const room = (await app.inject({ method: 'POST', url: '/rooms', payload: {} })).json() as Room;
  madeRooms.push(room.roomId);
  return room;
};

beforeAll(async () => {
  cfg = (await import('../src/config.js')).config;
  const { createServer } = await import('../src/server.js');
  app = await createServer();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('sem endereço');
  baseUrl = `http://127.0.0.1:${addr.port}`;
  const auth = await app.inject({
    method: 'POST',
    url: '/master/auth',
    payload: { user: 'test-user', password: 'test-password' }
  });
  token = auth.json().token;

  first = await createRoom();
  second = await createRoom();
  const admin = await register({ role: 'admin', roomId: first.roomId, pin: first.adminPin, host: 'exemplo.invalid' });
  const left = await register({ role: 'left', roomId: first.roomId, token: first.joinQRCodes.left.token });
  await register({ role: 'left', roomId: first.roomId, token: 'token-errado-digitado' });
  await register({ role: 'admin', roomId: second.roomId, pin: second.adminPin });
  await left.timeout(3000).emitWithAck('ref:vote', { vote: 'white' });
  await admin.timeout(3000).emitWithAck('screen:log', {
    n: 1,
    s: Date.now(),
    tab: 4294967295,
    rtt: 30,
    os: 2,
    osv: 17,
    e: [[20, 10, null, 1, 0, 1280, 720]]
  });
  await new Promise((r) => setTimeout(r, 120));
});

afterAll(async () => {
  while (sockets.length) sockets.pop()?.disconnect();
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const routes: Array<['GET' | 'POST', string]> = [
  ['GET', '/master/rooms'],
  ['GET', '/master/rooms/1'],
  ['GET', '/master/rooms/1/before'],
  ['GET', '/master/rooms/1/events'],
  ['POST', '/master/rooms/recording']
];

describe('acesso', () => {
  it.each(routes)('%s %s: 401 sem token, com token forjado e vencido', async (method, url) => {
    const call = async (headers: Record<string, string>) => {
      const res = await app.inject({ method, url, headers, ...(method === 'POST' ? { payload: { on: false } } : {}) });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
    };
    await call({});
    await call({ authorization: token });
    const forged = `${Buffer.from(JSON.stringify({ user: 'test-user', ts: Date.now() })).toString('base64url')}.assinatura`;
    await call(bearer(forged));
    const { generateMasterToken } = await import('../src/master-auth.js');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 25 * 3600_000);
    const expired = generateMasterToken('test-user');
    clock.mockRestore();
    await call(bearer(expired));
  });

  it('a pausa sem autorização não teve efeito', async () => {
    expect((await get('/master/rooms')).json().recording).toBe(true);
  });
});

describe('leitura', () => {
  it('lista, mais nova primeiro, com filtros e cursor', async () => {
    const body = (await get('/master/rooms')).json();
    expect(body.rooms.map((r: { code: string }) => r.code)).toEqual([second.roomId, first.roomId]);
    expect(body).toMatchObject({ next: null, recording: true });
    expect(body.since).toEqual(expect.any(Number));
    expect(body.rooms[1]).toMatchObject({ screens: 2, firstUse: 1, drops: 0, truncated: 0, live: true, endedMs: null });
    expect(body.rooms[1]).not.toHaveProperty('instance_id');

    const page = (await get('/master/rooms?limit=1')).json();
    expect(page.rooms).toHaveLength(1);
    const rest = (await get(`/master/rooms?limit=1&before=${page.next}`)).json();
    expect(rest.rooms[0].code).toBe(first.roomId);

    const only = async (query: string) =>
      (await get(`/master/rooms?${query}`)).json().rooms.map((r: { code: string }) => r.code);
    expect(await only(`code=${first.roomId.toLowerCase()}`)).toEqual([first.roomId]);
    expect(await only('first=1')).toEqual([first.roomId]);
    expect(await only('drops=1')).toEqual([]);
    expect(await only(`from=${Date.now() + 60_000}`)).toEqual([]);
    expect(await only(`to=${Date.now() - 3600_000}`)).toEqual([]);
    expect(await only('limit=100000')).toHaveLength(2);
  });

  it.each([
    'limit=0',
    'limit=-1',
    'limit=abc',
    'from=ontem',
    'to=1.5',
    'before=0',
    'code=AB%27%20OR%201=1',
    'code=a&code=b',
    'first=talvez',
    'drops=2'
  ])('400 em %s', async (query) => {
    const res = await get(`/master/rooms?${query}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid_query' });
  });

  it('uma sala: aparelhos; 404 e 400', async () => {
    const list = (await get(`/master/rooms?code=${first.roomId}`)).json();
    const body = (await get(`/master/rooms/${list.rooms[0].id}`)).json();
    expect(body.room.code).toBe(first.roomId);
    expect(body.devices).toHaveLength(2);
    expect(body.devices[0]).toMatchObject({ dev: 1, role: 1, screen: 1, uses: 0, os: 2, osMajor: 17, rttMs: 30 });
    expect((await get('/master/rooms/999999')).statusCode).toBe(404);
    expect((await get('/master/rooms/999999/events')).statusCode).toBe(404);
    for (const bad of ['abc', '0', '-1', '1.5', '1e3']) {
      expect((await get(`/master/rooms/${bad}`)).statusCode).toBe(400);
      expect((await get(`/master/rooms/${bad}/events`)).statusCode).toBe(400);
    }
    expect((await get('/master/rooms/1/events?after=x')).statusCode).toBe(400);
  });

  it('eventos em páginas de 2 mil, com next e live', async () => {
    const list = (await get(`/master/rooms?code=${second.roomId}`)).json();
    const id = list.rooms[0].id as number;
    const db = new Database(path.join(dataDir, 'room-log.db'));
    const insert = db.prepare('INSERT INTO room_log_event (log_id, seq, t, dev, kind) VALUES (?, ?, ?, 0, 25)');
    db.transaction(() => {
      for (let seq = 1000; seq < 3100; seq++) insert.run(id, seq, seq);
    })();
    db.close();

    const page = (await get(`/master/rooms/${id}/events`)).json();
    expect(page.events).toHaveLength(2000);
    expect(page.live).toBe(true);
    expect(page.next).toBe(page.events.at(-1)[0]);
    expect(page.events[0]).toHaveLength(9);
    const rest = (await get(`/master/rooms/${id}/events?after=${page.next}`)).json();
    expect(rest.next).toBeNull();
    expect(rest.events.length).toBeGreaterThan(0);
    expect(rest.events[0][0]).toBeGreaterThan(page.next);
  });

  it('thread sem responder ou banco com erro: 503 sem detalhe', async () => {
    const broken = vi
      .spyOn(LogProcess.prototype, 'request')
      .mockRejectedValue(Object.assign(new Error('/caminho/interno'), { code: 'CHILD_TIMEOUT' }));
    for (const url of ['/master/rooms', '/master/rooms/1', '/master/rooms/1/events']) {
      const res = await app.inject({ method: 'GET', url, headers: bearer(token) });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: 'log_unavailable' });
    }
    broken.mockRestore();
  });

  it('pausa e volta a gravar', async () => {
    const post = (payload: unknown) =>
      app.inject({ method: 'POST', url: '/master/rooms/recording', headers: bearer(token), payload: payload as object });
    for (const bad of [{}, { on: 'false' }, { on: 0 }]) {
      expect((await post(bad)).statusCode).toBe(400);
    }
    expect((await post({ on: false })).json()).toEqual({ recording: false, reason: 'manual' });
    expect((await get('/master/rooms')).json().recording).toBe(false);
    const socket = ioClient(baseUrl, { transports: ['websocket'], forceNew: true, reconnection: false });
    sockets.push(socket);
    const ack = await socket
      .timeout(3000)
      .emitWithAck('client:register', { role: 'admin', roomId: first.roomId, pin: first.adminPin });
    expect(ack).toEqual({ ok: true });
    expect((await post({ on: true })).json()).toEqual({ recording: true, reason: null });
  });
});

describe('visitas antes da sala', () => {
  const MIN = 60_000;
  const analyticsDb = () => new Database(process.env.ANALYTICS_DB_PATH as string);
  const sqlAt = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const OTHER_IP = '203.0.113.60';
  let roomIdA = '';
  let roomIdB = '';
  let roomIdC = '';

  /** Sala criada pela rede dada, para que a linha de criação tenha o mesmo hash das visitas. */
  const createRoomFrom = async (ip: string) => {
    const room = (await app.inject({ method: 'POST', url: '/rooms', headers: { 'x-forwarded-for': ip }, payload: {} })).json() as Room;
    madeRooms.push(room.roomId);
    return room;
  };

  /** Liga uma tela à sala para o registro existir no histórico; devolve o id da linha. */
  async function openLog(roomId: string, adminPin: string) {
    const admin = await register({ role: 'admin', roomId, pin: adminPin });
    await admin.timeout(3000).emitWithAck('screen:log', {
      n: 1, s: Date.now(), tab: 4294967295, rtt: 30, os: 2, osv: 17, e: [[20, 10, null, 1, 0, 1280, 720]]
    });
    await new Promise((r) => setTimeout(r, 150));
    const rooms = (await get('/master/rooms')).json().rooms as Array<{ id: number; code: string }>;
    return rooms.find((room) => room.code === roomId)!.id;
  }

  const trackPage = (payload: Record<string, unknown>, ip = CLIENT_IP) =>
    app.inject({
      method: 'POST',
      url: '/track/page',
      headers: { 'x-forwarded-for': ip, 'user-agent': USER_AGENT },
      payload
    });

  /** Move a última page_view gravada para a hora pedida. */
  function dateLastView(at: number) {
    const db = analyticsDb();
    db.prepare("UPDATE access_logs SET timestamp = ? WHERE id = (SELECT MAX(id) FROM access_logs WHERE event_type = 'page_view')").run(sqlAt(at));
    db.close();
  }

  it('200 com visita, criação e conexão; a criação vem antes do início do registro', async () => {
    const room = await createRoomFrom(CLIENT_IP);
    roomIdA = room.roomId;
    const created = Math.floor((Date.now() - 20 * MIN) / 1000) * 1000;
    const db = analyticsDb();
    db.prepare("UPDATE access_logs SET timestamp = ? WHERE event_type = 'room_created' AND room_id = ?").run(sqlAt(created), roomIdA);
    db.close();
    expect((await trackPage({ path: '/faq?adminPin=4321', device: 'mobile', locale: 'en-US', referrer: 'google.com' })).statusCode).toBe(200);
    dateLastView(created - 5 * MIN);
    const id = await openLog(roomIdA, room.adminPin);
    const res = await get(`/master/rooms/${id}/before`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toEqual({
      createdAt: new Date(created).toISOString(),
      windowMinutes: 60,
      devices: 1,
      truncated: false,
      visits: [
        {
          at: new Date(created - 5 * MIN).toISOString(),
          path: '/faq',
          locale: 'en-US',
          device: 'mobile',
          system: null,
          browser: null,
          from: 'google.com',
          city: null,
          country: null
        }
      ]
    });
    expect(JSON.stringify(body)).not.toContain('4321');
  });

  it('código reusado horas depois, com duas criações: vale a última antes do registro', async () => {
    const room = await createRoomFrom(CLIENT_IP);
    roomIdB = room.roomId;
    const now = Date.now();
    const db = analyticsDb();
    // primeira criação, de 8 horas antes, com visita da rede do teste
    db.prepare("UPDATE access_logs SET timestamp = ? WHERE event_type = 'room_created' AND room_id = ?").run(sqlAt(now - 8 * 60 * MIN), roomIdB);
    db.close();
    expect((await trackPage({ path: '/faq' })).statusCode).toBe(200);
    dateLastView(now - 8 * 60 * MIN - 10 * MIN);
    // segunda criação, 30 minutos atrás, de outra rede, com visita à página de cronômetro
    const { hashIpAddress } = await import('../src/analytics.js');
    const second = analyticsDb();
    second.prepare('INSERT INTO access_logs (event_type, room_id, ip, device, locale, referrer, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('room_created', roomIdB, hashIpAddress(OTHER_IP), '', '', '', sqlAt(now - 30 * MIN));
    second.prepare('INSERT INTO access_logs (event_type, room_id, ip, device, locale, referrer, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('page_view', '/timer', hashIpAddress(OTHER_IP), 'desktop', 'pt-BR', 'bing.com', sqlAt(now - 35 * MIN));
    second.close();
    const id = await openLog(roomIdB, room.adminPin);
    const body = (await get(`/master/rooms/${id}/before`)).json();
    expect(body.createdAt).toBe(new Date(sqlAt(now - 30 * MIN).replace(' ', 'T') + 'Z').toISOString());
    expect(body.visits.map((v: { path: string }) => v.path)).toEqual(['/timer']);
    expect(body.visits[0].from).toBe('bing.com');
  });

  it('sala sem linha de criação: 200 com createdAt null e lista vazia', async () => {
    const room = await createRoom();
    roomIdC = room.roomId;
    const db = analyticsDb();
    db.prepare("DELETE FROM access_logs WHERE event_type = 'room_created' AND room_id = ?").run(roomIdC);
    db.close();
    const id = await openLog(roomIdC, room.adminPin);
    const body = (await get(`/master/rooms/${id}/before`)).json();
    expect(body).toEqual({ createdAt: null, windowMinutes: 60, devices: 0, truncated: false, visits: [] });
  });

  it('400 para id inválido; 404 para sala inexistente', async () => {
    for (const id of ['abc', '0']) {
      expect((await get(`/master/rooms/${id}/before`)).statusCode).toBe(400);
    }
    const missing = await get('/master/rooms/999999/before');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'room_not_found' });
  });

  it('503 sem detalhe quando o histórico da sala ou o banco do site não respondem', async () => {
    const { AnalyticsStore } = await import('../src/analytics.js');
    const broken = vi.spyOn(AnalyticsStore.prototype, 'roomVisitsBefore').mockImplementation(() => {
      throw new Error('/caminho/interno');
    });
    const res = await get(`/master/rooms/${(await get('/master/rooms')).json().rooms[0].id}/before`);
    broken.mockRestore();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'log_unavailable' });
  });

  it('/track/page: texto que não é string responde 400, e o PIN não entra no banco', async () => {
    expect((await trackPage({ path: 123 })).statusCode).toBe(400);
    expect((await trackPage({ path: '/faq', referrer: 5 })).statusCode).toBe(400);
    expect((await trackPage({ path: '/faq', locale: 9 })).statusCode).toBe(400);
    const db = analyticsDb();
    const rows = db.prepare("SELECT room_id AS path FROM access_logs WHERE event_type = 'page_view'").all() as Array<{ path: string }>;
    db.close();
    expect(rows.some((row) => row.path.includes('4321'))).toBe(false);
  });
});

describe('o que não pode estar no banco nem nas respostas', () => {
  it('PIN, token, IP, hash de IP, user-agent, endereço ou texto digitado', async () => {
    const { hashIpAddress } = await import('../src/analytics.js');
    await new Promise((r) => setTimeout(r, 80));
    const secrets = [
      ...[first, second].flatMap((room) => Object.values(room.joinQRCodes).map((j) => j.token)),
      'token-errado-digitado',
      CLIENT_IP,
      '127.0.0.1',
      hashIpAddress(CLIENT_IP),
      'RLTestAgent',
      'exemplo.invalid',
      'http'
    ];
    const files = readdirSync(dataDir).filter((name) => name.startsWith('room-log.db'));
    expect(files.length).toBeGreaterThan(0);
    const raw = files.map((name) => readFileSync(path.join(dataDir, name)).toString('latin1')).join('');
    const answers = responses.join('\n');
    expect(raw).toContain(first.roomId);
    for (const secret of secrets) {
      expect(raw).not.toContain(secret);
      expect(answers).not.toContain(secret);
    }

    // Toda célula é número ou vazia, menos o código da sala (o PIN não tem onde morar)
    const db = new Database(path.join(dataDir, 'room-log.db'), { readonly: true });
    for (const table of ['room_log', 'room_log_device', 'room_log_event']) {
      for (const row of db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>) {
        for (const [column, value] of Object.entries(row)) {
          if (column === 'room_code') expect(madeRooms).toContain(value);
          else if (column === 'instance_id') expect(value).toBeNull();
          else expect(value === null || typeof value === 'number').toBe(true);
        }
      }
    }
    db.close();
    const keys = new Set<string>();
    JSON.parse(`[${responses.filter(Boolean).join(',')}]`, (key, value) => (keys.add(key), value));
    for (const key of keys) expect(key).not.toMatch(/pin|token|^ip|hash|agent|url|host/i);
  });
});

describe('com o histórico desligado', () => {
  it('as rotas não existem, como hoje', async () => {
    cfg.ROOM_LOG = false;
    const { createServer } = await import('../src/server.js');
    const other = await createServer();
    for (const [method, url] of routes) {
      const res = await other.inject({ method, url, headers: bearer(token) });
      expect(res.statusCode).toBe(404);
    }
    await other.close();
    cfg.ROOM_LOG = true;
  });
});
