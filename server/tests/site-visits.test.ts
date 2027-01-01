// Visitas do site para o painel: a montagem (função pura, com as regras de corte, rede, sala e teto)
// e a consulta no banco real (robô, período, conexão e hash do IP). A rota é testada em site-visits-routes.test.ts.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.GEO_ENABLED = 'false';

const { AnalyticsStore, hashIpAddress, periodWindow, previousWindowBounds } = await import('../src/analytics.js');
const { buildSiteVisits, SITE_PAGE_LIMIT, SITE_CREATION_LIMIT, SITE_CONNECTION_LIMIT } = await import('../src/site-visits.js');
const { sqlTime, visitFrom, visitPath } = await import('../src/room-visits.js');
type SitePageRow = import('../src/site-visits.js').SitePageRow;
type SiteCreationRow = import('../src/site-visits.js').SiteCreationRow;
type SiteJoinRow = import('../src/site-visits.js').SiteJoinRow;
type SiteVisitsInput = import('../src/site-visits.js').SiteVisitsInput;
type SiteVisitsResponse = import('../src/site-visits.js').SiteVisitsResponse;
type SiteVisitPage = import('../src/site-visits.js').SiteVisitPage;
type SiteDevice = import('../src/site-visits.js').SiteDevice;
const { CREATION_TOLERANCE_MS, VISIT_WINDOW_MINUTES } = await import('../src/room-visits.js');
const { VISIT_GAP_MINUTES } = await import('../src/site-visits.js');

const MIN = 60_000;
const T0 = Date.parse('2027-01-01T12:00:00Z');
const NET = hashIpAddress('198.51.100.20');
const OTHER_NET = hashIpAddress('198.51.100.99');
const iso = (ms: number) => new Date(ms).toISOString();

let seq = 0;
function page(ms: number, path: string, over: Partial<SitePageRow> = {}): SitePageRow {
  seq += 1;
  return {
    id: seq,
    timestamp: sqlTime(ms),
    ip: NET,
    path,
    device: 'desktop',
    locale: 'pt-BR',
    referrer: null,
    city: 'Florianópolis',
    country: 'BR',
    is_dc: 0,
    ...over
  };
}
const created = (ms: number, code: string, ip = NET): SiteCreationRow => ({ code, ip, timestamp: sqlTime(ms) });
const joined = (ms: number, role: string, code: string, ip = NET): SiteJoinRow => ({ ip, role, connected_at: sqlTime(ms), code });

function run(over: Partial<SiteVisitsInput> = {}) {
  return buildSiteVisits({ sinceMs: null, requesterHash: OTHER_NET, pages: [], creations: [], joins: [], ...over });
}
const roomsOf = (result: ReturnType<typeof run>) => result.visits.flatMap((visit) => visit.rooms);

describe('corte de visita', () => {
  it('intervalo de 30 minutos exatos continua a mesma visita', () => {
    const result = run({ pages: [page(T0, '/'), page(T0 + 30 * MIN, '/faq')] });
    expect(result.visits).toHaveLength(1);
    expect(result.visits[0].pages.map((p) => p.path)).toEqual(['/', '/faq']);
  });

  it('30 minutos e 1 segundo começa outra visita', () => {
    const result = run({ pages: [page(T0, '/'), page(T0 + 30 * MIN + 1000, '/faq')] });
    expect(result.visits).toHaveLength(2);
  });

  it('dois aparelhos na mesma rede são duas visitas', () => {
    const result = run({
      pages: [page(T0, '/windows', { device: 'desktop' }), page(T0 + MIN, '/windows', { device: 'mobile' })]
    });
    expect(result.visits).toHaveLength(2);
    expect(result.visits.map((v) => v.device).sort()).toEqual(['desktop', 'mobile']);
  });

  it('páginas iguais seguidas viram uma, com as aberturas contadas', () => {
    const result = run({
      pages: [page(T0, '/windows'), page(T0 + MIN, '/windows'), page(T0 + 2 * MIN, '/faq'), page(T0 + 3 * MIN, '/windows')]
    });
    expect(result.visits[0].pages).toEqual([
      { at: iso(T0), path: '/windows', times: 2 },
      { at: iso(T0 + 2 * MIN), path: '/faq', times: 1 },
      { at: iso(T0 + 3 * MIN), path: '/windows', times: 1 }
    ]);
  });
});

describe('sala criada e sala aberta', () => {
  it('sala criada 20 minutos depois de abrir /admin vai para essa visita', () => {
    const result = run({ pages: [page(T0, '/admin')], creations: [created(T0 + 20 * MIN, 'K7QX')] });
    expect(result.visits[0].rooms).toEqual([{ code: 'K7QX', at: iso(T0 + 20 * MIN), how: 'created' }]);
  });

  it('sala criada 61 minutos depois da última página fica de fora', () => {
    const result = run({ pages: [page(T0, '/admin')], creations: [created(T0 + 61 * MIN, 'K7QX')] });
    expect(result.visits[0].rooms).toEqual([]);
  });

  it('sala criada 59 minutos depois da última página entra', () => {
    const result = run({ pages: [page(T0, '/admin')], creations: [created(T0 + 59 * MIN, 'K7QX')] });
    expect(result.visits[0].rooms).toHaveLength(1);
  });

  it('criação sem /admin na visita não entra em visita nenhuma', () => {
    const result = run({ pages: [page(T0, '/windows')], creations: [created(T0 + MIN, 'K7QX')] });
    expect(result.visits[0].rooms).toEqual([]);
  });

  it('duas visitas da mesma rede disputando a criação: vence a de /admin mais recente', () => {
    const result = run({
      pages: [
        page(T0, '/admin', { device: 'desktop' }),
        page(T0 + 10 * MIN, '/admin', { device: 'mobile' })
      ],
      creations: [created(T0 + 12 * MIN, 'K7QX')]
    });
    const mobile = result.visits.find((v) => v.device === 'mobile');
    const desktop = result.visits.find((v) => v.device === 'desktop');
    expect(mobile?.rooms.map((r) => r.code)).toEqual(['K7QX']);
    expect(desktop?.rooms).toEqual([]);
  });

  it('duas salas na mesma visita, em ordem de hora', () => {
    const result = run({
      pages: [page(T0, '/admin')],
      creations: [created(T0 + 10 * MIN, 'BBBB'), created(T0 + 5 * MIN, 'AAAA')]
    });
    expect(result.visits[0].rooms.map((r) => [r.code, r.how])).toEqual([
      ['AAAA', 'created'],
      ['BBBB', 'created']
    ]);
  });

  it('criou e entrou na mesma sala: vale created, com a hora da criação', () => {
    const result = run({
      pages: [page(T0, '/admin')],
      creations: [created(T0 + MIN, 'K7QX')],
      joins: [joined(T0 + 2 * MIN, 'admin', 'K7QX')]
    });
    expect(result.visits[0].rooms).toEqual([{ code: 'K7QX', at: iso(T0 + MIN), how: 'created' }]);
  });

  it('papel da conexão que não combina com a página não conta', () => {
    const result = run({ pages: [page(T0, '/admin')], joins: [joined(T0 + MIN, 'left', 'K7QX')] });
    expect(roomsOf(result)).toEqual([]);
    const display = run({ pages: [page(T0, '/ref')], joins: [joined(T0 + MIN, 'display', 'K7QX')] });
    expect(roomsOf(display)).toEqual([]);
  });

  it('árbitro entra pela página /ref e aparece como joined', () => {
    const result = run({ pages: [page(T0 - MIN, '/'), page(T0, '/ref')], joins: [joined(T0 + MIN, 'left', 'K7QX')] });
    expect(roomsOf(result)).toEqual([{ code: 'K7QX', at: iso(T0 + MIN), how: 'joined' }]);
  });

  it('entrada 5 s antes da página é aceita; 6 s antes não', () => {
    const ok = run({ pages: [page(T0, '/'), page(T0 + 10_000, '/ref')], joins: [joined(T0 + 5_000, 'left', 'K7QX')] });
    expect(roomsOf(ok)).toHaveLength(1);
    const late = run({ pages: [page(T0, '/'), page(T0 + 11_000, '/ref')], joins: [joined(T0 + 5_000, 'left', 'K7QX')] });
    expect(roomsOf(late)).toEqual([]);
  });

  it('entrada 30 minutos depois da última página entra; 30 minutos e 1 segundo depois não', () => {
    const ok = run({ pages: [page(T0, '/'), page(T0, '/display')], joins: [joined(T0 + 30 * MIN, 'display', 'K7QX')] });
    expect(roomsOf(ok)).toHaveLength(1);
    const late = run({ pages: [page(T0, '/'), page(T0, '/display')], joins: [joined(T0 + 30 * MIN + 1000, 'display', 'K7QX')] });
    expect(roomsOf(late)).toEqual([]);
  });

  it('conexão de outra rede não entra', () => {
    const result = run({ pages: [page(T0, '/ref')], joins: [joined(T0 + MIN, 'left', 'K7QX', OTHER_NET)] });
    expect(roomsOf(result)).toEqual([]);
  });

  it('lastAt leva em conta a sala, quando ela é o último acontecimento', () => {
    const result = run({ pages: [page(T0, '/'), page(T0, '/ref')], joins: [joined(T0 + 25 * MIN, 'left', 'K7QX')] });
    expect(result.visits[0].lastAt).toBe(iso(T0 + 25 * MIN));
  });
});

describe('telas de sala, VPN e período', () => {
  it('visita só de telas de sala fica fora da lista e conta em roomScreens', () => {
    const result = run({ pages: [page(T0, '/ref'), page(T0 + MIN, '/display'), page(T0 + 2 * MIN, '/ref/K7QX')] });
    expect(result.visits).toEqual([]);
    expect(result.roomScreens).toBe(1);
    expect(result.hidden).toBe(0);
  });

  it('VPN sem sala conta em hidden; VPN com sala entra na lista', () => {
    const without = run({ pages: [page(T0, '/windows', { is_dc: 1 })] });
    expect(without.visits).toEqual([]);
    expect(without.hidden).toBe(1);
    const withRoom = run({
      pages: [page(T0, '/admin', { is_dc: 1 })],
      creations: [created(T0 + MIN, 'K7QX')]
    });
    expect(withRoom.visits).toHaveLength(1);
    expect(withRoom.hidden).toBe(0);
  });

  it('visita que atravessa o início do período entra inteira', () => {
    const since = Date.parse('2027-01-01T00:00:00Z');
    const result = run({
      sinceMs: since,
      pages: [page(since - 10 * MIN, '/faq'), page(since + 5 * MIN, '/windows')]
    });
    expect(result.visits).toHaveLength(1);
    expect(result.visits[0].startedAt).toBe(iso(since - 10 * MIN));
    expect(result.visits[0].pages.map((p) => p.path)).toEqual(['/faq', '/windows']);
  });

  it('visita que terminou antes do início do período não entra', () => {
    const since = Date.parse('2027-01-01T00:00:00Z');
    const result = run({ sinceMs: since, pages: [page(since - 60 * MIN, '/faq')] });
    expect(result.visits).toEqual([]);
  });

  it('teto de páginas: a visita que começou antes do registro mais antigo lido sai, e truncated vale', () => {
    const pages = Array.from({ length: SITE_PAGE_LIMIT + 1 }, (_, i) => page(T0 + i * 1000, '/windows'));
    const result = run({ pages });
    expect(result.truncated).toBe(true);
    expect(result.visits).toEqual([]);
    expect(result.roomScreens).toBe(0);
    expect(result.hidden).toBe(0);
  });

  it('teto de páginas: visita que começa até 30 minutos depois do corte sai; depois disso, entra', () => {
    const cutRow = page(T0, '/faq', { device: 'desktop' });
    const late = (start: number) => Array.from({ length: SITE_PAGE_LIMIT }, (_, i) => page(start + i * 1000, '/windows', { device: 'mobile' }));
    const within = run({ pages: [cutRow, ...late(T0 + 20 * MIN)] });
    expect(within.visits).toEqual([]);
    expect(within.truncated).toBe(true);
    const after = run({ pages: [cutRow, ...late(T0 + 31 * MIN)] });
    expect(after.visits).toHaveLength(1);
    expect(after.visits[0].device).toBe('mobile');
    expect(after.truncated).toBe(true);
  });

  it('exatamente o teto não trunca', () => {
    const pages = Array.from({ length: SITE_PAGE_LIMIT }, (_, i) => page(T0 + i * 1000, '/windows'));
    expect(run({ pages }).truncated).toBe(false);
  });

  it('teto de criações: a visita que começou antes do registro mais antigo de sala sai, e o resto fica', () => {
    const creations = [created(T0 + MIN, 'OLD'), ...Array.from({ length: SITE_CREATION_LIMIT }, (_, i) => created(T0 + 10 * MIN + i * 1000, `C${i}`))];
    const result = run({
      pages: [page(T0, '/admin', { device: 'desktop' }), page(T0 + 11 * MIN, '/admin', { device: 'mobile' })],
      creations
    });
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
    expect(result.visits.flatMap((v) => v.rooms).some((r) => r.code === 'OLD')).toBe(false);
    expect(result.roomScreens).toBe(0);
    expect(result.hidden).toBe(0);
  });

  it('teto de conexões: a visita que começou antes da conexão mais antiga lida sai, e truncated vale', () => {
    const joins = [joined(T0 + MIN, 'left', 'OLD'), ...Array.from({ length: SITE_CONNECTION_LIMIT }, (_, i) => joined(T0 + 10 * MIN + i * 1000, 'left', 'C'))];
    const result = run({
      pages: [
        page(T0 - MIN, '/'),
        page(T0, '/ref', { device: 'desktop' }),
        page(T0 + 11 * MIN, '/', { device: 'mobile' }),
        page(T0 + 11 * MIN, '/ref', { device: 'mobile' })
      ],
      joins
    });
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
    expect(result.roomScreens).toBe(0);
    expect(result.hidden).toBe(0);
  });

  it('sem estourar nenhum teto, truncated fica falso mesmo com registros de sala', () => {
    const result = run({ pages: [page(T0, '/admin')], creations: [created(T0 + MIN, 'K7QX')], joins: [joined(T0 + 2 * MIN, 'admin', 'K7QX')] });
    expect(result.truncated).toBe(false);
  });

  it('sem estourar o teto, truncated fica falso', () => {
    expect(run({ pages: [page(T0, '/')] }).truncated).toBe(false);
  });
});

describe('linhas incompletas e caminhos', () => {
  it('linha sem IP fica de fora', () => {
    const result = run({ pages: [page(T0, '/', { ip: '' })] });
    expect(result.visits).toEqual([]);
  });

  it('linha sem cidade nem aparelho continua valendo, com null', () => {
    const result = run({ pages: [page(T0, '/', { city: '', device: '', country: '', locale: '', referrer: '' })] });
    expect(result.visits[0]).toMatchObject({ device: null, city: null, country: null, locale: null, from: null });
  });

  it('caminho gravado com PIN ou token sai sem o que vem depois do ?, ; ou #', () => {
    const result = run({
      pages: [
        page(T0, '/ref/K7QX?pin=1234'),
        page(T0 + MIN, '/admin;token=abc'),
        page(T0 + 2 * MIN, '/display#token=T0KEN')
      ]
    });
    const paths = result.visits.flatMap((v) => v.pages.map((p) => p.path));
    expect(paths).toEqual(['/ref', '/admin', '/display']);
    expect(result.visits.length).toBe(1);
    const body = JSON.stringify(result);
    expect(body).not.toContain('1234');
    expect(body).not.toContain('token');
    expect(body).not.toContain('T0KEN');
  });

  it('página fora do conhecido sai como /outra, sem o caminho cru', () => {
    const result = run({ pages: [page(T0, '/admin/1234')] });
    expect(result.visits[0].pages[0].path).toBe('/outra');
  });
});

describe('rede de quem pede e campos que não podem sair', () => {
  it('sameNetwork vale quando o hash de quem pede é o da visita', () => {
    const result = run({ requesterHash: NET, pages: [page(T0, '/')] });
    expect(result.visits[0].sameNetwork).toBe(true);
    const other = run({ requesterHash: OTHER_NET, pages: [page(T0, '/')] });
    expect(other.visits[0].sameNetwork).toBe(false);
  });

  it('a resposta não contém hash de IP, IP, user agent nem query', () => {
    const result = run({ requesterHash: NET, pages: [page(T0, '/ref?pin=1234')], joins: [joined(T0, 'left', 'K7QX')] });
    const body = JSON.stringify(result);
    expect(body).not.toContain(NET);
    expect(body).not.toContain('198.51.100');
    expect(body).not.toContain('Mozilla');
    expect(body).not.toContain('?');
  });

  it('visita tem a forma do contrato', () => {
    const result = run({ requesterHash: NET, pages: [page(T0, '/windows')] });
    expect(Object.keys(result).sort()).toEqual(['hidden', 'roomScreens', 'truncated', 'visits']);
    expect(Object.keys(result.visits[0]).sort()).toEqual(
      ['city', 'country', 'device', 'from', 'id', 'lastAt', 'locale', 'pages', 'rooms', 'sameNetwork', 'startedAt'].sort()
    );
  });
});

describe('consulta no banco', () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'rl-site-visits-'));
  const store = new AnalyticsStore(path.join(dataDir, 'analytics.db'));
  type Raw = { prepare: (sql: string) => { run: (...a: unknown[]) => unknown } };
  const db = (store as unknown as { db: Raw }).db;
  const NOW = Date.parse('2027-01-10T15:00:00Z');
  const IP = '203.0.113.40';
  const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130';
  const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

  function put(eventType: string, roomId: string, ip: string, at: number, meta: Record<string, unknown> = {}) {
    store.logAccess(eventType, roomId, ip, { device: 'desktop', locale: 'pt-BR', userAgent: DESKTOP_UA, ...meta } as Parameters<AnalyticsStore['logAccess']>[3]);
    db.prepare('UPDATE access_logs SET timestamp = ? WHERE id = (SELECT MAX(id) FROM access_logs)').run(sqlTime(at));
  }

  put('page_view', '/admin', IP, NOW - 10 * MIN);
  put('room_created', 'QWER', IP, NOW - 9 * MIN);
  put('page_view', '/faq', '203.0.113.41', NOW - 3 * MIN, { device: 'mobile' });
  put('page_view', '/windows', '203.0.113.42', NOW - 2 * MIN, { userAgent: BOT_UA });
  put('page_view', '/old', IP, NOW - 40 * 86400_000);

  const sessionId = store.logSessionCreated('QWER', '1234');
  store.logConnection(sessionId, 'admin', null, IP, '');
  db.prepare('UPDATE connections SET connected_at = ? WHERE id = (SELECT MAX(id) FROM connections)').run(sqlTime(NOW - 9 * MIN));

  afterAll(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('robô declarado não entra nem conta em hidden', () => {
    const result = store.siteVisits('all', 0, hashIpAddress('203.0.113.42'), NOW);
    expect(result.visits.some((v) => v.pages.some((p) => p.path === '/windows'))).toBe(false);
    expect(result.hidden).toBe(0);
  });

  it('30 dias deixa de fora a visita de 40 dias atrás e "all" traz', () => {
    const old = iso(NOW - 40 * 86400_000);
    const monthly = store.siteVisits('30d', 0, hashIpAddress(IP), NOW);
    expect(JSON.stringify(monthly)).not.toContain(old);
    const everything = store.siteVisits('all', 0, hashIpAddress(IP), NOW);
    expect(JSON.stringify(everything)).toContain(old);
  });

  it('sala criada pela rede aparece na visita com /admin, e a rede de quem pede fica marcada', () => {
    const result = store.siteVisits('today', 0, hashIpAddress(IP), NOW);
    const visit = result.visits.find((v) => v.pages.some((p) => p.path === '/admin'));
    expect(visit?.rooms).toEqual([{ code: 'QWER', at: iso(NOW - 9 * MIN), how: 'created' }]);
    expect(visit?.sameNetwork).toBe(true);
    expect(JSON.stringify(result)).not.toContain(hashIpAddress(IP));
  });

  it('período desconhecido é 30 dias', () => {
    expect(store.siteVisits('xyz', 0, hashIpAddress(IP), NOW)).toEqual(store.siteVisits('30d', 0, hashIpAddress(IP), NOW));
  });

  it('banco fechado sobe como erro', () => {
    const fake = new AnalyticsStore(path.join(dataDir, 'closed.db'));
    (fake as unknown as { db: null }).db = null;
    expect(() => fake.siteVisits('30d', 0, 'x', NOW)).toThrow();
  });
});

// Referência simples: a mesma regra, sem índice, varrendo tudo. A montagem nova tem de dar o mesmo resultado.
const REF_ROLE = new Map<string, string[]>([
  ['admin', ['/admin']],
  ['left', ['/ref']],
  ['center', ['/ref']],
  ['right', ['/ref']],
  ['display', ['/display', '/legend', '/timer']]
]);
const REF_SCREENS = new Set(['/ref', '/display', '/legend', '/timer']);
const msOf = (sql: string) => Date.parse(`${sql.replace(' ', 'T')}.000Z`);

function referenceVisits(input: SiteVisitsInput): SiteVisitsResponse {
  type Rec = { ms: number } & Record<string, unknown>;
  const cap = <T extends Rec>(list: T[], limit: number, cmp: (a: T, b: T) => number) => {
    const sorted = [...list].sort(cmp);
    return sorted.length > limit
      ? { kept: sorted.slice(0, limit), cut: sorted[sorted.length - 1].ms as number | null }
      : { kept: sorted, cut: null as number | null };
  };
  const pages = cap(
    input.pages.filter((r) => r.ip).map((r) => ({ ms: msOf(r.timestamp), row: r })) as Array<Rec & { row: SitePageRow }>,
    SITE_PAGE_LIMIT,
    (a, b) => b.ms - a.ms || b.row.id - a.row.id
  );
  const creations = cap(
    input.creations.filter((r) => r.ip && r.code).map((r) => ({ ms: msOf(r.timestamp), code: r.code, ip: r.ip })),
    SITE_CREATION_LIMIT,
    (a, b) => b.ms - a.ms || a.code.localeCompare(b.code) || a.ip.localeCompare(b.ip)
  );
  const joins = cap(
    input.joins.filter((r) => r.ip && r.code && REF_ROLE.has(r.role)).map((r) => ({ ms: msOf(r.connected_at), code: r.code, ip: r.ip, role: r.role })),
    SITE_CONNECTION_LIMIT,
    (a, b) => b.ms - a.ms || a.code.localeCompare(b.code) || a.ip.localeCompare(b.ip) || a.role.localeCompare(b.role)
  );

  type Hit = { ms: number; at: string; path: string; row: SitePageRow };
  type Room = { code: string; ms: number; at: string; how: 'created' | 'joined' };
  type V = { order: number; ip: string; hits: Hit[]; rooms: Map<string, Room>; dc: boolean };
  const visits: V[] = [];
  for (const p of [...pages.kept].reverse()) {
    const device = p.row.device ?? '';
    const same = visits.filter((v) => v.ip === p.row.ip && (v.hits[0].row.device ?? '') === device);
    let v: V | undefined = same[same.length - 1];
    if (v && p.ms - v.hits[v.hits.length - 1].ms > VISIT_GAP_MINUTES * 60_000) v = undefined;
    if (!v) {
      v = { order: visits.length, ip: p.row.ip, hits: [], rooms: new Map(), dc: false };
      visits.push(v);
    }
    v.hits.push({ ms: p.ms, at: iso(p.ms), path: visitPath(p.row.path), row: p.row });
    if (p.row.is_dc === 1) v.dc = true;
  }
  const addRoom = (v: V, code: string, ms: number, how: 'created' | 'joined') => {
    const cur = v.rooms.get(code);
    if (!cur || (how === 'created' && cur.how === 'joined')) {
      v.rooms.set(code, { code, ms, at: iso(ms), how });
    } else if ((how === 'created') === (cur.how === 'created') && ms < cur.ms) {
      cur.ms = ms;
      cur.at = iso(ms);
    }
  };
  const lastMs = (v: V) => v.hits[v.hits.length - 1].ms;
  for (const c of creations.kept) {
    let best: { v: V; ms: number } | null = null;
    for (const v of visits) {
      if (v.ip !== c.ip) continue;
      for (const h of v.hits) {
        if (h.path === '/admin' && h.ms <= c.ms + CREATION_TOLERANCE_MS && (!best || h.ms > best.ms)) best = { v, ms: h.ms };
      }
    }
    if (!best || lastMs(best.v) < c.ms - VISIT_WINDOW_MINUTES * 60_000) continue;
    addRoom(best.v, c.code, c.ms, 'created');
  }
  for (const j of joins.kept) {
    const wanted = REF_ROLE.get(j.role) ?? [];
    let best: { v: V; ms: number } | null = null;
    for (const v of visits) {
      if (v.ip !== j.ip || lastMs(v) < j.ms - VISIT_GAP_MINUTES * 60_000) continue;
      for (const h of v.hits) {
        if (wanted.includes(h.path) && h.ms <= j.ms + CREATION_TOLERANCE_MS && (!best || h.ms > best.ms)) best = { v, ms: h.ms };
      }
    }
    if (best) addRoom(best.v, j.code, j.ms, 'joined');
  }

  const lastOf = (v: V): { ms: number; at: string } => {
    let last = { ms: lastMs(v), at: iso(lastMs(v)) };
    for (const r of v.rooms.values()) if (r.ms > last.ms) last = { ms: r.ms, at: r.at };
    return last;
  };
  const pagesCut = pages.cut === null ? null : pages.cut + VISIT_GAP_MINUTES * 60_000;
  let roomScreens = 0;
  let hidden = 0;
  const listed: V[] = [];
  for (const v of visits) {
    const start = v.hits[0].ms;
    if (pagesCut !== null && start <= pagesCut) continue;
    if (creations.cut !== null && start <= creations.cut + CREATION_TOLERANCE_MS) continue;
    if (joins.cut !== null && start <= joins.cut + CREATION_TOLERANCE_MS) continue;
    if (input.sinceMs !== null && lastOf(v).ms < input.sinceMs) continue;
    if (v.hits.every((h) => REF_SCREENS.has(h.path))) roomScreens += 1;
    else if (v.dc && v.rooms.size === 0) hidden += 1;
    else listed.push(v);
  }
  const firstOf = <T,>(v: V, pick: (row: SitePageRow) => T | null): T | null => {
    for (const h of v.hits) {
      const x = pick(h.row);
      if (x !== null) return x;
    }
    return null;
  };
  return {
    visits: listed.reverse().map((v) => {
      const pagesOut: SiteVisitPage[] = [];
      for (const h of v.hits) {
        const last = pagesOut[pagesOut.length - 1];
        if (last && last.path === h.path) last.times += 1;
        else pagesOut.push({ at: h.at, path: h.path, times: 1 });
      }
      const rooms = [...v.rooms.values()].sort((a, b) => a.ms - b.ms || a.code.localeCompare(b.code)).map((r) => ({ code: r.code, at: r.at, how: r.how }));
      return {
        id: v.hits[0].row.id,
        startedAt: v.hits[0].at,
        lastAt: lastOf(v).at,
        device: firstOf<SiteDevice>(v, (r) => (r.device === 'desktop' || r.device === 'mobile' || r.device === 'tablet' ? r.device : null)),
        locale: firstOf(v, (r) => r.locale || null),
        from: firstOf(v, (r) => visitFrom(r.referrer)),
        city: firstOf(v, (r) => r.city || null),
        country: firstOf(v, (r) => r.country || null),
        sameNetwork: v.ip === input.requesterHash,
        pages: pagesOut,
        rooms
      };
    }),
    roomScreens,
    hidden,
    truncated: pages.cut !== null || creations.cut !== null || joins.cut !== null
  };
}

/** Sorteio com semente fixa: poucas redes, muitos aparelhos, horas coladas, empates e buracos de 30 e 60 min. */
function scenario(seed: number): SiteVisitsInput {
  let x = seed * 2654435761 + 12345;
  const rnd = () => {
    x = (x * 1103515245 + 12345) >>> 0;
    return x / 4294967296;
  };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const nets = Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, i) => hashIpAddress(`198.51.100.${10 + i}`));
  const devices = ['desktop', 'mobile', 'tablet', ''];
  const paths = ['/', '/admin', '/ref', '/display', '/faq', '/ref/K1?pin=9'];
  const steps = [0, 1, 5, 30, 60, 300, 1799, 1800, 1801, 3599, 3600, 3601, 7200];
  let clock = T0;
  const pages: SitePageRow[] = [];
  const n = Math.floor(rnd() * 40);
  for (let i = 0; i < n; i++) {
    clock += pick(steps) * 1000;
    pages.push(page(clock, pick(paths), { ip: pick(nets), device: pick(devices), is_dc: rnd() < 0.15 ? 1 : 0 }));
  }
  const span = Math.max(clock - T0, 60_000);
  const creations: SiteCreationRow[] = Array.from({ length: Math.floor(rnd() * 8) }, () =>
    created(T0 + Math.floor(rnd() * span / 1000) * 1000, pick(['AAAA', 'BBBB', 'CCCC']), pick(nets))
  );
  const joins: SiteJoinRow[] = Array.from({ length: Math.floor(rnd() * 12) }, () =>
    joined(T0 + Math.floor(rnd() * span / 1000) * 1000, pick(['admin', 'left', 'center', 'right', 'display', 'sala']), pick(['AAAA', 'BBBB', 'CCCC']), pick(nets))
  );
  const sinceMs = rnd() < 0.3 ? T0 + Math.floor(rnd() * span / 1000) * 1000 : null;
  return { sinceMs, requesterHash: pick(nets), pages, creations, joins };
}

describe('montagem nova igual à referência simples', () => {
  it('300 cenários sorteados dão o mesmo resultado', () => {
    let rooms = 0;
    let screens = 0;
    let listed = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const input = scenario(seed);
      const fast = buildSiteVisits(input);
      expect(fast, `cenário ${seed}`).toEqual(referenceVisits(input));
      rooms += fast.visits.reduce((n, v) => n + v.rooms.length, 0);
      screens += fast.roomScreens;
      listed += fast.visits.length;
    }
    // Garante que o sorteio exercita salas, telas de sala e visitas listadas
    expect(rooms).toBeGreaterThan(50);
    expect(screens).toBeGreaterThan(20);
    expect(listed).toBeGreaterThan(200);
  });
});

// Banco real: cada teto estourado pelo banco, folga de 5 s, recuo de 120 min, períodos estranhos e fuso.
describe('banco: tetos, folgas, períodos e fuso', () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  type Stmt = { run: (...a: unknown[]) => { lastInsertRowid: number | bigint }; all: (...a: unknown[]) => unknown[] };
  type Db = { prepare: (sql: string) => Stmt; transaction: <T>(fn: () => T) => () => T };
  const NOW = Date.parse('2027-01-10T15:00:00Z');
  const A_NET = hashIpAddress('203.0.113.1');
  const B_NET = hashIpAddress('203.0.113.2');
  const stamp = (ms: number) => sqlTime(ms);

  function freshStore() {
    const dir = mkdtempSync(path.join(tmpdir(), 'rl-site-visits-db-'));
    dirs.push(dir);
    const store = new AnalyticsStore(path.join(dir, 'analytics.db'));
    const db = (store as unknown as { db: Db }).db;
    return { store, db };
  }
  const insertPage = (db: Db, ms: number, ip: string, path: string, device: string) =>
    db.prepare(`INSERT INTO access_logs (event_type, room_id, ip, timestamp, device, is_dc, is_bot) VALUES ('page_view', ?, ?, ?, ?, 0, 0)`).run(path, ip, stamp(ms), device);
  const insertCreation = (db: Db, ms: number, ip: string, code: string) =>
    db.prepare(`INSERT INTO access_logs (event_type, room_id, ip, timestamp, device, is_dc, is_bot) VALUES ('room_created', ?, ?, ?, '', 0, 0)`).run(code, ip, stamp(ms));
  const session = (db: Db, code: string) => Number(db.prepare(`INSERT INTO sessions (room_id, admin_pin_hash) VALUES (?, 'x')`).run(code).lastInsertRowid);
  const insertConnection = (db: Db, sessionId: number, role: string, ip: string, ms: number) =>
    db.prepare(`INSERT INTO connections (session_id, role, ip, connected_at, is_dc) VALUES (?, ?, ?, ?, 0)`).run(sessionId, role, ip, stamp(ms));

  it('teto de páginas pelo banco: a visita mais antiga sai e truncated vale', () => {
    const { store, db } = freshStore();
    db.transaction(() => {
      insertPage(db, NOW - 600 * MIN, A_NET, '/faq', 'desktop');
      for (let i = 0; i < SITE_PAGE_LIMIT; i++) insertPage(db, NOW - 300 * MIN + i * 1000, B_NET, '/windows', 'mobile');
    })();
    const result = store.siteVisits('7d', 0, B_NET, NOW);
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
    expect(result.visits[0].pages[0].times).toBe(SITE_PAGE_LIMIT);
  });

  it('teto de criações pelo banco: a visita que criou a sala mais antiga sai e truncated vale', () => {
    const { store, db } = freshStore();
    db.transaction(() => {
      insertPage(db, NOW - 600 * MIN, A_NET, '/admin', 'desktop');
      insertCreation(db, NOW - 599 * MIN, A_NET, 'DONO');
      insertPage(db, NOW - 300 * MIN, B_NET, '/faq', 'mobile');
      for (let i = 0; i < SITE_CREATION_LIMIT; i++) insertCreation(db, NOW - 300 * MIN + i * 1000, B_NET, `X${i}`);
    })();
    const result = store.siteVisits('7d', 0, B_NET, NOW);
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
    expect(result.visits.flatMap((v) => v.rooms).some((r) => r.code === 'DONO')).toBe(false);
  });

  it('teto de conexões pelo banco: a visita da conexão mais antiga sai, a da mais nova fica com a sala', () => {
    const { store, db } = freshStore();
    const dono = session(db, 'DONO');
    const zz = session(db, 'ZZZZ');
    db.transaction(() => {
      insertPage(db, NOW - 600 * MIN, A_NET, '/admin', 'desktop');
      insertConnection(db, dono, 'admin', A_NET, NOW - 599 * MIN);
      insertPage(db, NOW - 300 * MIN, B_NET, '/', 'mobile');
      insertPage(db, NOW - 300 * MIN, B_NET, '/ref', 'mobile');
      for (let i = 0; i < SITE_CONNECTION_LIMIT; i++) insertConnection(db, zz, 'left', B_NET, NOW - 300 * MIN + (i % 1800) * 1000);
    })();
    const result = store.siteVisits('7d', 0, B_NET, NOW);
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
    expect(result.visits[0].rooms).toEqual([expect.objectContaining({ code: 'ZZZZ', how: 'joined' })]);
  });

  it('consulta de conexões vem da mais recente para a mais antiga', () => {
    const { store, db } = freshStore();
    const spy = vi.spyOn(db, 'prepare');
    store.siteVisits('7d', 0, A_NET, NOW);
    const sqls = spy.mock.calls.map((call) => String(call[0]));
    expect(sqls.some((sql) => sql.includes('FROM connections c JOIN sessions s') && sql.includes('ORDER BY c.connected_at DESC, c.id DESC LIMIT ?'))).toBe(true);
    spy.mockRestore();
  });

  it('folga de 5 s na consulta: sala criada e conexão 4 s antes do início da busca ainda contam', () => {
    const { store, db } = freshStore();
    const look = Date.parse('2027-01-09T22:00:00Z');
    const sid = session(db, 'JOIN1');
    db.transaction(() => {
      insertPage(db, look, A_NET, '/admin', 'desktop');
      for (let t = look + 25 * MIN; t <= Date.parse('2027-01-10T00:10:00Z'); t += 25 * MIN) insertPage(db, t, A_NET, '/', 'desktop');
      insertCreation(db, look - 4000, A_NET, 'LATE');
      insertConnection(db, sid, 'admin', A_NET, look - 4000);
    })();
    const result = store.siteVisits('today', 0, A_NET, NOW);
    const rooms = result.visits.flatMap((v) => v.rooms);
    expect(rooms).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'LATE', how: 'created' }), expect.objectContaining({ code: 'JOIN1', how: 'joined' })]));
  });

  it('recuo de 120 minutos: visita que começou 90 min antes do período sai inteira', () => {
    const { store, db } = freshStore();
    const since = Date.parse('2027-01-10T00:00:00Z');
    db.transaction(() => {
      for (const offset of [-90, -65, -40, -15, 10]) insertPage(db, since + offset * MIN, A_NET, '/', 'desktop');
    })();
    const result = store.siteVisits('today', 0, A_NET, NOW);
    expect(result.visits).toHaveLength(1);
    expect(result.visits[0].startedAt).toBe(new Date(since - 90 * MIN).toISOString());
    expect(result.visits[0].pages.reduce((n, p) => n + p.times, 0)).toBe(5);
  });

  it('período estranho vale 30 dias: constructor, toString, __proto__ e hasOwnProperty', () => {
    const { store, db } = freshStore();
    insertPage(db, NOW - 20 * 86400_000, A_NET, '/faq', 'desktop');
    const base = store.siteVisits('30d', 0, A_NET, NOW);
    expect(base.visits).toHaveLength(1);
    for (const period of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(store.siteVisits(period, 0, A_NET, NOW)).toEqual(base);
    }
    expect(periodWindow('constructor', 0, NOW)).toEqual(periodWindow('30d', 0, NOW));
    expect(previousWindowBounds('constructor', 0, NOW)).toEqual(previousWindowBounds('30d', 0, NOW));
  });

  it('fuso: visita de 09:00 de Brasília entra no "hoje" de -180 e não no de UTC', () => {
    const { store, db } = freshStore();
    const now = Date.parse('2027-01-10T02:00:00Z');
    insertPage(db, Date.parse('2027-01-09T12:00:00Z'), A_NET, '/faq', 'desktop');
    expect(store.siteVisits('today', -180, A_NET, now).visits).toHaveLength(1);
    expect(store.siteVisits('today', 0, A_NET, now).visits).toHaveLength(0);
  });
});

describe('pura: folga de 5 s no corte e papel display', () => {
  const X = T0 + 10 * MIN;
  it('corte de salas: visita que começou 4 s depois do registro mais antigo sai; 6 s depois entra', () => {
    const creations = [created(X, 'OLD'), ...Array.from({ length: SITE_CREATION_LIMIT }, (_, i) => created(X + (i + 1) * 1000, `C${i}`))];
    const result = run({
      pages: [page(X + 4 * 1000, '/admin', { device: 'desktop' }), page(X + 6 * 1000, '/admin', { device: 'mobile' })],
      creations
    });
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
  });

  it('corte de conexões: visita que começou 3 s depois do registro mais antigo sai; 6 s depois entra', () => {
    const joins = [joined(X, 'left', 'OLD'), ...Array.from({ length: SITE_CONNECTION_LIMIT }, (_, i) => joined(X + (i + 1) * 1000, 'left', 'C'))];
    const result = run({
      pages: [
        page(X + 3 * 1000, '/', { device: 'desktop' }),
        page(X + 4 * 1000, '/ref', { device: 'desktop' }),
        page(X + 6 * 1000, '/', { device: 'mobile' }),
        page(X + 6 * 1000, '/ref', { device: 'mobile' })
      ],
      joins
    });
    expect(result.truncated).toBe(true);
    expect(result.visits.map((v) => v.device)).toEqual(['mobile']);
  });

  it('papel display vale com /legend e /timer', () => {
    for (const screen of ['/legend', '/timer']) {
      const result = run({ pages: [page(T0 - MIN, '/'), page(T0, screen)], joins: [joined(T0 + MIN, 'display', 'K7QX')] });
      expect(roomsOf(result)).toEqual([{ code: 'K7QX', at: iso(T0 + MIN), how: 'joined' }]);
    }
  });
});
