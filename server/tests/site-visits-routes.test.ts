// Rota GET /master/visits: credencial, formato da resposta, período e tz inválidos, rede de quem pede,
// falha do banco sem detalhe para fora, e nenhum hash de IP, IP, user agent ou query na resposta.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io as ioClient, type Socket } from 'socket.io-client';

process.env.TELEMETRY_ENABLED = 'false';
process.env.GEO_ENABLED = 'false';
process.env.LOG_LEVEL = 'silent';
process.env.MASTER_USER = 'test-user';
process.env.MASTER_PASSWORD = 'test-password';
process.env.MASTER_TOKEN_SECRET = 'test-secret';
process.env.TRUST_PROXY_HOPS = '1';
process.env.ROOM_LOG = 'off';
const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-site-visits-routes-'));
process.env.ANALYTICS_DB_PATH = path.join(dataDir, 'analytics.db');

type App = Awaited<ReturnType<typeof import('../src/server.js')['createServer']>>;

const CLIENT_IP = '203.0.113.77';
const OTHER_IP = '203.0.113.88';
const USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) RLTestAgent';
const sockets: Socket[] = [];
let app: App;
let baseUrl = '';
let token = '';
let roomId = '';

async function visitFrom(ip: string, body: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url: '/track/page',
    headers: { 'x-forwarded-for': ip, 'user-agent': USER_AGENT },
    payload: body
  });
}

async function get(url: string, ip = CLIENT_IP, auth = token) {
  return app.inject({
    method: 'GET',
    url,
    headers: { authorization: `Bearer ${auth}`, 'x-forwarded-for': ip, 'user-agent': USER_AGENT }
  });
}

beforeAll(async () => {
  const { createServer } = await import('../src/server.js');
  app = await createServer();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('sem endereço');
  baseUrl = `http://127.0.0.1:${addr.port}`;
  const auth = await app.inject({ method: 'POST', url: '/master/auth', payload: { user: 'test-user', password: 'test-password' } });
  token = auth.json().token;

  expect((await visitFrom(CLIENT_IP, { path: '/', device: 'mobile', locale: 'pt-BR', referrer: 'google.com' })).statusCode).toBe(200);
  expect((await visitFrom(CLIENT_IP, { path: '/admin?pin=9999', device: 'desktop', locale: 'pt-BR' })).statusCode).toBe(200);
  const room = (await app.inject({ method: 'POST', url: '/rooms', headers: { 'x-forwarded-for': CLIENT_IP }, payload: {} })).json();
  roomId = room.roomId;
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
  await socket.timeout(3000).emitWithAck('client:register', { role: 'admin', roomId, pin: room.adminPin, host: 'exemplo.invalid' });
});

afterAll(async () => {
  while (sockets.length) sockets.pop()?.disconnect();
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('acesso', () => {
  it('sem credencial: 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/master/visits' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });

  it('credencial errada: 401', async () => {
    const res = await get('/master/visits', CLIENT_IP, 'token-errado');
    expect(res.statusCode).toBe(401);
  });
});

describe('resposta', () => {
  it('200 com o formato do contrato', async () => {
    const res = await get('/master/visits?period=30d&tz=-180');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['hidden', 'roomScreens', 'truncated', 'visits']);
    const admin = body.visits.find((v: { pages: Array<{ path: string }> }) => v.pages.some((p) => p.path === '/admin'));
    expect(admin).toBeDefined();
    expect(admin.device).toBe('desktop');
    expect(admin.rooms).toEqual([{ code: roomId, at: expect.any(String), how: 'created' }]);
    expect(admin.sameNetwork).toBe(true);
    expect(body.truncated).toBe(false);
  });

  it('a visita da página inicial traz o domínio de origem e o aparelho', async () => {
    const body = (await get('/master/visits?period=all')).json();
    const home = body.visits.find((v: { pages: Array<{ path: string }> }) => v.pages.some((p) => p.path === '/'));
    expect(home).toMatchObject({ device: 'mobile', locale: 'pt-BR', from: 'google.com' });
  });

  it('período desconhecido e tz inválido respondem 200 como os padrões', async () => {
    expect((await get('/master/visits?period=ano-passado&tz=abc')).statusCode).toBe(200);
    const a = (await get('/master/visits?period=xyz&tz=lixo')).json();
    const b = (await get('/master/visits?period=30d&tz=0')).json();
    expect(a).toEqual(b);
  });

  it('sameNetwork falso para quem pede de outra rede', async () => {
    const body = (await get('/master/visits?period=all', OTHER_IP)).json();
    expect(body.visits.every((v: { sameNetwork: boolean }) => v.sameNetwork === false)).toBe(true);
  });

  it('a resposta não tem hash de IP, IP, user agent nem query', async () => {
    const res = await get('/master/visits?period=all');
    const text = res.body;
    const { hashIpAddress } = await import('../src/analytics.js');
    expect(text).not.toContain(hashIpAddress(CLIENT_IP));
    expect(text).not.toContain(CLIENT_IP);
    expect(text).not.toContain('RLTestAgent');
    expect(text).not.toContain('pin=');
    expect(text).not.toContain('9999');
  });

  it('o tz da consulta chega ao banco', async () => {
    const { AnalyticsStore } = await import('../src/analytics.js');
    const spy = vi.spyOn(AnalyticsStore.prototype, 'siteVisits');
    const res = await get('/master/visits?period=today&tz=-180');
    const tzArg = spy.mock.calls.at(-1)?.[1];
    spy.mockRestore();
    expect(res.statusCode).toBe(200);
    expect(tzArg).toBe(-180);
  });

  it('banco fora: 503 sem detalhe', async () => {
    const { AnalyticsStore } = await import('../src/analytics.js');
    const broken = vi.spyOn(AnalyticsStore.prototype, 'siteVisits').mockImplementation(() => {
      throw new Error('/caminho/interno');
    });
    const res = await get('/master/visits?period=30d');
    broken.mockRestore();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'visits_unavailable' });
    expect(res.body).not.toContain('/caminho');
  });
});
