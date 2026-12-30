// Visitas da mesma rede antes da criação da sala: janela, rede, código repetido,
// teto e campos que não podem sair na resposta. A rota é testada em room-log-routes.test.ts.
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.GEO_ENABLED = 'false';

const { AnalyticsStore, hashIpAddress } = await import('../src/analytics.js');
const { buildRoomVisits, cleanRecordedPath, isoFromSql, sqlTime, toVisit, visitFrom, visitPath, VISIT_LIMIT } =
  await import('../src/room-visits.js');

const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-visits-'));
const store = new AnalyticsStore(path.join(dataDir, 'analytics.db'));
type Raw = { prepare: (sql: string) => { run: (...a: unknown[]) => unknown } };
const db = (store as unknown as { db: Raw }).db;

const NET_A = '198.51.100.20';
const NET_B = '198.51.100.99';
const CREATED = Date.parse('2026-12-30T18:20:00Z');
const MIN = 60_000;

/** Grava uma linha com a hora pedida (o registro usa a hora do momento). */
function insert(eventType: string, roomId: string, ip: string, at: number, meta?: { device?: string; locale?: string; referrer?: string }) {
  store.logAccess(eventType, roomId, ip, { ...meta, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130' });
  db.prepare('UPDATE access_logs SET timestamp = ? WHERE id = (SELECT MAX(id) FROM access_logs)').run(sqlTime(at));
}

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

insert('room_created', 'WXYZ', NET_A, CREATED);
insert('page_view', '/en-US/faq', NET_A, CREATED - 5 * MIN, { device: 'mobile', locale: 'en-US', referrer: 'google.com' });
insert('page_view', '/', NET_A, CREATED - 59 * MIN, { device: 'tablet', locale: 'pt-BR', referrer: 'refereelights.app' });
insert('page_view', '/old', NET_A, CREATED - 61 * MIN, { device: 'desktop', locale: 'pt-BR' });
insert('page_view', '/after', NET_A, CREATED + 2 * MIN, { device: 'desktop', locale: 'pt-BR' });
insert('page_view', '/outra-rede', NET_B, CREATED - 3 * MIN, { device: 'desktop', locale: 'es-ES', referrer: 'bing.com' });

describe('janela e rede', () => {
  const result = store.roomVisitsBefore('WXYZ', CREATED);

  it('devolve a hora da criação e a janela de 60 minutos', () => {
    expect(result.createdAt).toBe('2026-12-30T18:20:00.000Z');
    expect(result.windowMinutes).toBe(60);
  });

  it('inclui visitas de até 60 minutos antes e exclui a de 61 minutos e as de depois', () => {
    expect(result.visits.map((v) => v.path)).toEqual(['/', '/faq']);
  });

  it('não mostra visitas de outra rede', () => {
    expect(result.visits.some((v) => v.from === 'bing.com')).toBe(false);
  });

  it('conta aparelhos distintos e mantém ordem crescente de hora', () => {
    expect(result.devices).toBe(2);
    expect(result.visits.map((v) => v.at)).toEqual(['2026-12-30T17:21:00.000Z', '2026-12-30T18:15:00.000Z']);
    expect(result.truncated).toBe(false);
  });
});

describe('código de sala repetido', () => {
  it('usa a última criação até o início do registro, não a de outra rede', () => {
    // mesmo código, meses antes, com visita de outra rede
    const oldCreated = Date.parse('2026-10-01T10:00:00Z');
    insert('room_created', 'WXYZ', NET_B, oldCreated);
    insert('page_view', '/ref/left;pin=4321', NET_B, oldCreated - 10 * MIN, { device: 'tablet' });
    const result = store.roomVisitsBefore('WXYZ', CREATED);
    expect(result.createdAt).toBe('2026-12-30T18:20:00.000Z');
    expect(result.visits.map((v) => v.path)).toEqual(['/', '/faq']);
  });

  it('a criação antiga, com o registro dela, devolve as visitas dela', () => {
    const oldStart = Date.parse('2026-10-01T10:00:00Z');
    const result = store.roomVisitsBefore('WXYZ', oldStart);
    expect(result.createdAt).toBe('2026-10-01T10:00:00.000Z');
    expect(result.visits.map((v) => v.path)).toEqual(['/ref']);
  });
});

describe('sala sem linha de criação ou sem visitas', () => {
  it('sem linha de criação: createdAt null, lista vazia', () => {
    const result = store.roomVisitsBefore('NAOH', Date.parse('2026-12-01T12:00:00Z'));
    expect(result).toEqual({ createdAt: null, windowMinutes: 60, devices: 0, truncated: false, visits: [] });
  });

  it('criação sem visitas antes dela: lista vazia', () => {
    insert('room_created', 'SOLO', '203.0.113.200', Date.parse('2026-12-29T08:00:00Z'));
    const result = store.roomVisitsBefore('SOLO', Date.parse('2026-12-29T08:00:00Z'));
    expect(result.createdAt).toBe('2026-12-29T08:00:00.000Z');
    expect(result.visits).toEqual([]);
    expect(result.devices).toBe(0);
  });
});

describe('teto e campos', () => {
  const BIG_CREATED = Date.parse('2026-12-28T20:00:00Z');
  insert('room_created', 'BIGG', NET_A, BIG_CREATED);
  for (let i = 1; i <= VISIT_LIMIT + 5; i++) {
    insert('page_view', '/faq', NET_A, BIG_CREATED - i * 10_000, { device: 'desktop', locale: 'pt-BR' });
  }
  const result = store.roomVisitsBefore('BIGG', BIG_CREATED);

  it('traz só as mais recentes até o teto, com truncated', () => {
    expect(result.truncated).toBe(true);
    expect(result.visits).toHaveLength(VISIT_LIMIT);
    expect(result.visits.at(-1)!.at).toBe(new Date(BIG_CREATED - 10_000).toISOString());
    expect(result.visits.at(0)!.at).toBe(new Date(BIG_CREATED - VISIT_LIMIT * 10_000).toISOString());
  });

  it('nenhum campo proibido sai na resposta', () => {
    const body = JSON.stringify(result);
    expect(body).not.toContain(hashIpAddress(NET_A));
    expect(body).not.toContain(NET_A);
    expect(body).not.toContain('Mozilla');
    expect(body).not.toMatch(/"(ip|ua|userAgent|user_agent|lat|lng|latitude|longitude|query)"/);
    for (const visit of result.visits) {
      expect(Object.keys(visit).sort()).toEqual(['at', 'browser', 'city', 'country', 'device', 'from', 'locale', 'path', 'system']);
      expect(visit.system).toBeNull();
      expect(visit.browser).toBeNull();
    }
  });
});

describe('caminho e origem', () => {
  it('cleanRecordedPath decodifica e corta em ?, #, ; e &', () => {
    expect(cleanRecordedPath('/admin%3FadminPin=4321')).toBe('/admin');
    expect(cleanRecordedPath('/admin%253FadminPin%253D4321')).toBe('/admin');
    expect(cleanRecordedPath('/ref/left;pin=4321')).toBe('/ref/left');
    expect(cleanRecordedPath('/faq?x=1#y')).toBe('/faq');
    expect(cleanRecordedPath('/a&token=9')).toBe('/a');
    expect(cleanRecordedPath('/%E0%A4%A')).toBe('/%E0%A4%A');
  });

  it('visitPath só devolve páginas conhecidas, sem idioma, e troca o resto por /outra', () => {
    expect(visitPath('/en-US/faq')).toBe('/faq');
    expect(visitPath('/es-ES')).toBe('/');
    expect(visitPath('/')).toBe('/');
    expect(visitPath(null)).toBe('/');
    expect(visitPath('/admin%3FadminPin=4321')).toBe('/admin');
    expect(visitPath('/ref/left;pin=4321')).toBe('/ref');
    expect(visitPath('/en-US/ref/[judge]')).toBe('/ref');
    expect(visitPath('/faq/')).toBe('/faq');
    expect(visitPath('/servicos/x')).toBe('/outra');
    expect(visitPath('/en-USA/x')).toBe('/outra');
    expect(visitPath('/404')).toBe('/outra');
  });

  it('visitFrom: domínio só, nulo para o próprio site, IP ou texto sem formato de domínio', () => {
    expect(visitFrom('google.com')).toBe('google.com');
    expect(visitFrom('refereelights.app')).toBeNull();
    expect(visitFrom('www.refereelights.app')).toBeNull();
    expect(visitFrom('203.0.113.5')).toBeNull();
    expect(visitFrom('localhost')).toBeNull();
    expect(visitFrom('')).toBeNull();
    expect(visitFrom(null)).toBeNull();
  });

  it('toVisit põe null nos campos vazios', () => {
    expect(toVisit({ timestamp: '2026-12-30 18:00:00', path: '/', device: '', locale: '', referrer: '', city: '', country: '' })).toEqual({
      at: '2026-12-30T18:00:00.000Z',
      path: '/',
      locale: null,
      device: null,
      system: null,
      browser: null,
      from: null,
      city: null,
      country: null
    });
  });

  it('sqlTime e isoFromSql fazem o ida e volta do formato do banco', () => {
    expect(sqlTime(Date.parse('2026-12-30T18:20:05Z'))).toBe('2026-12-30 18:20:05');
    expect(isoFromSql('2026-12-30 18:20:05')).toBe('2026-12-30T18:20:05.000Z');
  });

  it('buildRoomVisits corta no teto e devolve em ordem crescente', () => {
    const rows = Array.from({ length: VISIT_LIMIT + 1 }, (_, i) => ({
      timestamp: sqlTime(Date.parse('2026-12-30T18:00:00Z') - i * 1000),
      path: '/faq',
      device: 'mobile',
      locale: 'pt-BR',
      referrer: '',
      city: '',
      country: ''
    }));
    const out = buildRoomVisits('2026-12-30T18:00:00.000Z', rows, 1);
    expect(out.truncated).toBe(true);
    expect(out.visits).toHaveLength(VISIT_LIMIT);
    expect(out.visits[0].at).toBe(isoFromSql(sqlTime(Date.parse('2026-12-30T18:00:00Z') - (VISIT_LIMIT - 1) * 1000)));
    expect(out.visits.at(-1)!.at).toBe('2026-12-30T18:00:00.000Z');
  });
});
