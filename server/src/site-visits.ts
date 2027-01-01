// Visitas do site para o painel (GET /master/visits): páginas de uma mesma rede e do mesmo tipo
// de aparelho, com as salas que essa rede criou ou abriu. Este módulo só monta a resposta a partir
// das linhas já lidas; a consulta e os tetos de leitura ficam em AnalyticsStore.siteVisits.

import { CREATION_TOLERANCE_MS, isoFromSql, visitFrom, visitPath, VISIT_WINDOW_MINUTES } from './room-visits.js';

const MIN_MS = 60_000;

/** Intervalo maior que isto entre duas páginas da mesma rede e aparelho começa outra visita. */
export const VISIT_GAP_MINUTES = 30;
/** Antes do início do período a consulta busca isto, para não cortar quem passou da meia-noite. */
export const SITE_VISIT_LOOKBACK_MINUTES = 120;
export const SITE_PAGE_LIMIT = 5000;
export const SITE_CREATION_LIMIT = 5000;
export const SITE_CONNECTION_LIMIT = 20000;

const GAP_MS = VISIT_GAP_MINUTES * MIN_MS;
const WINDOW_MS = VISIT_WINDOW_MINUTES * MIN_MS;

const ROOM_SCREENS: ReadonlySet<string> = new Set(['/ref', '/display', '/legend', '/timer']);
/** Página que a conexão precisa ter aberta na visita para contar como entrada naquela sala. */
const ROLE_PAGES: ReadonlyMap<string, readonly string[]> = new Map([
  ['admin', ['/admin']],
  ['left', ['/ref']],
  ['center', ['/ref']],
  ['right', ['/ref']],
  ['display', ['/display', '/legend', '/timer']]
]);
const DEVICES: ReadonlySet<string> = new Set(['desktop', 'mobile', 'tablet']);

export type SiteDevice = 'desktop' | 'mobile' | 'tablet';

/** page_view já sem robô, com ip (hash) preenchido. Colunas com o nome que a consulta devolve. */
export interface SitePageRow {
  id: number;
  timestamp: string;
  ip: string;
  path: string | null;
  device: string | null;
  locale: string | null;
  referrer: string | null;
  city: string | null;
  country: string | null;
  is_dc: number;
}

/** room_created: código da sala em `code`, hash de quem criou em `ip`. */
export interface SiteCreationRow {
  code: string;
  ip: string;
  timestamp: string;
}

/** Conexão numa sala: hash de IP, papel e hora de entrada. */
export interface SiteJoinRow {
  ip: string;
  role: string;
  connected_at: string;
  code: string;
}

export interface SiteVisitsInput {
  /** Início do período em ms; null = todo o histórico. */
  sinceMs: number | null;
  /** Hash do IP de quem pede a lista. */
  requesterHash: string;
  /** Mais recentes primeiro. A consulta pede um a mais que o teto para saber se estourou. */
  pages: SitePageRow[];
  /** Mais recentes primeiro. A consulta pede um a mais que o teto para saber se estourou. */
  creations: SiteCreationRow[];
  /** Mais recentes primeiro. A consulta pede um a mais que o teto para saber se estourou. */
  joins: SiteJoinRow[];
}

export interface SiteVisitPage {
  at: string;
  path: string;
  times: number;
}

export interface SiteVisitRoom {
  code: string;
  at: string;
  how: 'created' | 'joined';
}

export interface SiteVisit {
  id: number;
  startedAt: string;
  lastAt: string;
  device: SiteDevice | null;
  locale: string | null;
  from: string | null;
  city: string | null;
  country: string | null;
  sameNetwork: boolean;
  pages: SiteVisitPage[];
  rooms: SiteVisitRoom[];
}

export interface SiteVisitsResponse {
  visits: SiteVisit[];
  roomScreens: number;
  hidden: number;
  truncated: boolean;
}

/** Instante de um registro: ms para comparar e ISO (com .000Z) para mostrar. */
interface Moment {
  ms: number;
  at: string;
}

interface Visit {
  /** Ordem de criação da visita (desempate quando dois hits têm a mesma hora). */
  order: number;
  /** Hash do IP da rede. */
  ip: string;
  /** Em ordem crescente de hora. */
  hits: Hit[];
  /** Hits de cada caminho, em ordem crescente de hora. */
  byPath: Map<string, Hit[]>;
  rooms: Map<string, RoomEvent>;
  /** Datacenter ou VPN em alguma página da visita. */
  dc: boolean;
}

interface Hit extends Moment {
  row: SitePageRow;
  path: string;
  visit: Visit;
}

interface RoomEvent extends Moment {
  code: string;
  how: 'created' | 'joined';
}

function momentOf(sqlTimestamp: string): Moment {
  const at = isoFromSql(sqlTimestamp);
  return { ms: Date.parse(at), at };
}

function lastPageMs(visit: Visit): number {
  return visit.hits[visit.hits.length - 1].ms;
}

/** Último acontecimento da visita: a última página ou a última sala, o que for mais tarde. */
function lastEvent(visit: Visit): Moment {
  const lastHit = visit.hits[visit.hits.length - 1];
  let last: Moment = { ms: lastHit.ms, at: lastHit.at };
  for (const room of visit.rooms.values()) if (room.ms > last.ms) last = room;
  return last;
}

/** Sala criada ou aberta. Se a visita criou a sala, vale "created" e a hora da criação. */
function addRoom(visit: Visit, code: string, moment: Moment, how: 'created' | 'joined'): void {
  const current = visit.rooms.get(code);
  if (!current) {
    visit.rooms.set(code, { code, ms: moment.ms, at: moment.at, how });
    return;
  }
  if (how === 'created' && current.how === 'joined') {
    visit.rooms.set(code, { code, ms: moment.ms, at: moment.at, how });
    return;
  }
  if ((how === 'created') === (current.how === 'created') && moment.ms < current.ms) {
    current.ms = moment.ms;
    current.at = moment.at;
  }
}

/** Último hit com hora até `limitMs` (lista em ordem crescente), ou null. */
function latestAtOrBefore(hits: Hit[], limitMs: number): Hit | null {
  let lo = 0;
  let hi = hits.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (hits[mid].ms <= limitMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found === -1 ? null : hits[found];
}

/** Primeiro índice em que o predicado vale. Na lista, o predicado é falso e depois verdadeiro. */
function firstIndexWhere(visits: Visit[], pred: (visit: Visit) => boolean): number {
  let lo = 0;
  let hi = visits.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pred(visits[mid])) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Entre dois hits, o de hora mais tarde; em empate de hora, vale a visita criada antes. */
function betterHit(candidate: Hit, current: Hit | null): Hit {
  if (!current) return candidate;
  if (candidate.ms > current.ms) return candidate;
  if (candidate.ms === current.ms && candidate.visit.order < current.visit.order) return candidate;
  return current;
}

/** Até `limit` itens, os mais recentes (`compare` ordena do mais recente para o mais antigo). `cut` = hora do mais antigo lido, se estourou. */
function capList<T extends Moment>(items: T[], limit: number, compare: (a: T, b: T) => number): { kept: T[]; cut: number | null } {
  const sorted = [...items].sort(compare);
  if (sorted.length <= limit) return { kept: sorted, cut: null };
  return { kept: sorted.slice(0, limit), cut: sorted[sorted.length - 1].ms };
}

function firstValue<T>(visit: Visit, pick: (row: SitePageRow) => T | null): T | null {
  for (const hit of visit.hits) {
    const value = pick(hit.row);
    if (value !== null) return value;
  }
  return null;
}

function toSiteVisit(visit: Visit, requesterHash: string): SiteVisit {
  const pages: SiteVisitPage[] = [];
  for (const hit of visit.hits) {
    const last = pages[pages.length - 1];
    if (last && last.path === hit.path) last.times += 1;
    else pages.push({ at: hit.at, path: hit.path, times: 1 });
  }
  const rooms: SiteVisitRoom[] = [...visit.rooms.values()]
    .sort((a, b) => a.ms - b.ms || a.code.localeCompare(b.code))
    .map((room) => ({ code: room.code, at: room.at, how: room.how }));
  return {
    id: visit.hits[0].row.id,
    startedAt: visit.hits[0].at,
    lastAt: lastEvent(visit).at,
    device: firstValue<SiteDevice>(visit, (row) => (row.device !== null && DEVICES.has(row.device) ? (row.device as SiteDevice) : null)),
    locale: firstValue(visit, (row) => row.locale || null),
    from: firstValue(visit, (row) => visitFrom(row.referrer)),
    city: firstValue(visit, (row) => row.city || null),
    country: firstValue(visit, (row) => row.country || null),
    sameNetwork: visit.ip === requesterHash,
    pages,
    rooms
  };
}

/**
 * Monta as visitas do período. Regras: páginas de uma rede e aparelho formam visita (intervalo de até
 * 30 min); sala criada vai para a visita com a abertura de /admin mais recente até 5 s depois da criação,
 * se a visita tiver página até 60 min antes; sala aberta vai para a visita com a página do papel da
 * conexão, de 5 s antes da página até 30 min depois da última página. Visita só de telas de sala fica
 * fora da lista (contada em roomScreens); visita de datacenter ou VPN sem sala conta em hidden.
 *
 * Tetos: cada lista chega com um registro a mais. Se estourar, as visitas que começaram antes do mais
 * antigo registro lido saem da resposta (nas páginas, também as que começaram até 30 min depois dele,
 * porque podem ter perdido o começo), e truncated vale. Visita cortada não conta em roomScreens nem em hidden.
 *
 * Busca: por rede e aparelho, as visitas ficam em ordem e não se sobrepõem. Cada pedido de sala ou de
 * conexão é uma busca binária, e não uma varredura das páginas da rede.
 */
export function buildSiteVisits(input: SiteVisitsInput): SiteVisitsResponse {
  const pageRows = input.pages
    .filter((row) => Boolean(row.ip))
    .map((row) => ({ row, ...momentOf(row.timestamp) }))
    .filter((item) => Number.isFinite(item.ms));
  const pagesCap = capList(pageRows, SITE_PAGE_LIMIT, (a, b) => b.ms - a.ms || b.row.id - a.row.id);

  const creationRows = input.creations
    .filter((row) => Boolean(row.ip) && Boolean(row.code))
    .map((row) => ({ code: row.code, ip: row.ip, ...momentOf(row.timestamp) }))
    .filter((item) => Number.isFinite(item.ms));
  const creationsCap = capList(
    creationRows,
    SITE_CREATION_LIMIT,
    (a, b) => b.ms - a.ms || a.code.localeCompare(b.code) || a.ip.localeCompare(b.ip)
  );

  const joinRows = input.joins
    .filter((row) => Boolean(row.ip) && Boolean(row.code) && ROLE_PAGES.has(row.role))
    .map((row) => ({ code: row.code, ip: row.ip, role: row.role, ...momentOf(row.connected_at) }))
    .filter((item) => Number.isFinite(item.ms));
  const joinsCap = capList(
    joinRows,
    SITE_CONNECTION_LIMIT,
    (a, b) => b.ms - a.ms || a.code.localeCompare(b.code) || a.ip.localeCompare(b.ip) || a.role.localeCompare(b.role)
  );

  const truncated = pagesCap.cut !== null || creationsCap.cut !== null || joinsCap.cut !== null;
  const pagesExcludeUpTo = pagesCap.cut === null ? null : pagesCap.cut + GAP_MS;
  // Folga de 5 s: a sala ou a conexão pode ser da página que veio um pouco antes do corte
  const creationsExcludeUpTo = creationsCap.cut === null ? null : creationsCap.cut + CREATION_TOLERANCE_MS;
  const joinsExcludeUpTo = joinsCap.cut === null ? null : joinsCap.cut + CREATION_TOLERANCE_MS;

  // Montagem das visitas, em ordem crescente de hora
  const visits: Visit[] = [];
  const deviceVisits = new Map<string, Visit[]>();
  const openVisit = new Map<string, Visit>();
  const adminHits = new Map<string, Hit[]>();
  const deviceKeysByIp = new Map<string, string[]>();
  for (const { row, ms, at } of [...pagesCap.kept].reverse()) {
    const key = `${row.ip}|${row.device ?? ''}`;
    let visit = openVisit.get(key);
    if (visit && ms - lastPageMs(visit) > GAP_MS) visit = undefined;
    if (!visit) {
      visit = { order: visits.length, ip: row.ip, hits: [], byPath: new Map(), rooms: new Map(), dc: false };
      visits.push(visit);
      openVisit.set(key, visit);
      const list = deviceVisits.get(key);
      if (list) {
        list.push(visit);
      } else {
        deviceVisits.set(key, [visit]);
        const keys = deviceKeysByIp.get(row.ip);
        if (keys) keys.push(key);
        else deviceKeysByIp.set(row.ip, [key]);
      }
    }
    const path = visitPath(row.path);
    const hit: Hit = { row, ms, at, path, visit };
    visit.hits.push(hit);
    const perPath = visit.byPath.get(path);
    if (perPath) perPath.push(hit);
    else visit.byPath.set(path, [hit]);
    if (path === '/admin') {
      const list = adminHits.get(key);
      if (list) list.push(hit);
      else adminHits.set(key, [hit]);
    }
    if (row.is_dc === 1) visit.dc = true;
  }

  // Sala criada: a abertura de /admin mais recente até 5 s depois da criação, em qualquer aparelho da rede
  for (const creation of creationsCap.kept) {
    const limit = creation.ms + CREATION_TOLERANCE_MS;
    let best: Hit | null = null;
    for (const key of deviceKeysByIp.get(creation.ip) ?? []) {
      const hit = latestAtOrBefore(adminHits.get(key) ?? [], limit);
      if (hit) best = betterHit(hit, best);
    }
    if (!best) continue;
    if (lastPageMs(best.visit) < creation.ms - WINDOW_MS) continue;
    addRoom(best.visit, creation.code, { ms: creation.ms, at: creation.at }, 'created');
  }

  // Sala aberta: página do papel da conexão de 5 s antes até 30 min depois da última página da visita
  for (const join of joinsCap.kept) {
    const wanted = ROLE_PAGES.get(join.role) ?? [];
    const limit = join.ms + CREATION_TOLERANCE_MS;
    const floor = join.ms - GAP_MS;
    let best: Hit | null = null;
    for (const key of deviceKeysByIp.get(join.ip) ?? []) {
      const list = deviceVisits.get(key) ?? [];
      for (let i = firstIndexWhere(list, (visit) => lastPageMs(visit) >= floor); i < list.length && list[i].hits[0].ms <= limit; i++) {
        for (const path of wanted) {
          const hit = latestAtOrBefore(list[i].byPath.get(path) ?? [], limit);
          if (hit) best = betterHit(hit, best);
        }
      }
    }
    if (best) addRoom(best.visit, join.code, { ms: join.ms, at: join.at }, 'joined');
  }

  let roomScreens = 0;
  let hidden = 0;
  const listed: Visit[] = [];
  for (const visit of visits) {
    const start = visit.hits[0].ms;
    if (pagesExcludeUpTo !== null && start <= pagesExcludeUpTo) continue;
    if (creationsExcludeUpTo !== null && start <= creationsExcludeUpTo) continue;
    if (joinsExcludeUpTo !== null && start <= joinsExcludeUpTo) continue;
    if (input.sinceMs !== null && lastEvent(visit).ms < input.sinceMs) continue;
    if (visit.hits.every((hit) => ROOM_SCREENS.has(hit.path))) {
      roomScreens += 1;
      continue;
    }
    if (visit.dc && visit.rooms.size === 0) {
      hidden += 1;
      continue;
    }
    listed.push(visit);
  }

  // As visitas foram criadas em ordem crescente de primeira página: o inverso é da mais recente para a mais antiga.
  return {
    visits: listed.reverse().map((visit) => toSiteVisit(visit, input.requesterHash)),
    roomScreens,
    hidden,
    truncated
  };
}
