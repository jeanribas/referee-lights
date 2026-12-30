// Visitas do site vindas da mesma rede nos minutos antes de uma sala ser criada.
// A ligação é o hash do IP: a linha room_created de access_logs guarda o código
// da sala e o hash de quem a criou; as visitas são as page_view com esse hash.
// Este módulo só monta a resposta a partir das linhas; a consulta fica no analytics.

export const VISIT_WINDOW_MINUTES = 60;
/** Folga depois do início do registro da sala: a criação é a última antes dele. */
export const CREATION_TOLERANCE_MS = 5000;
export const VISIT_LIMIT = 200;

const OWN_SITE_HOST = 'refereelights.app';
const LOCALE_PREFIX = /^\/(pt-BR|en-US|es-ES)(?=\/|$)/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const DOMAIN = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const CUT = /[?#;&]/;

/** Páginas que existem no site (frontend/src/pages). Qualquer outro caminho sai como "/outra". */
export const KNOWN_PAGES: ReadonlySet<string> = new Set([
  '/',
  '/admin',
  '/any-competition',
  '/display',
  '/faq',
  '/legend',
  '/obs-overlay',
  '/powerlifting-light-system',
  '/privacy',
  '/ref',
  '/timer',
  '/windows'
]);

export interface PageViewRow {
  timestamp: string;
  /** Caminho gravado em room_id nas page_view. */
  path: string | null;
  device: string | null;
  locale: string | null;
  referrer: string | null;
  city: string | null;
  country: string | null;
}

export interface CreationRow {
  ip: string;
  timestamp: string;
}

export interface Visit {
  at: string;
  path: string;
  locale: string | null;
  device: string | null;
  /** Não gravados: access_logs guarda user_agent vazio. Ficam sempre null até haver registro. */
  system: null;
  browser: null;
  from: string | null;
  city: string | null;
  country: string | null;
}

export interface RoomVisits {
  /** Hora da criação; null quando não há linha de criação para o registro. */
  createdAt: string | null;
  windowMinutes: number;
  devices: number;
  truncated: boolean;
  visits: Visit[];
}

/** Hora no formato que o SQLite grava em timestamp (UTC, 'AAAA-MM-DD HH:MM:SS'). */
export function sqlTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

/** Hora do SQLite para ISO com milissegundos zerados (a precisão é de segundo). */
export function isoFromSql(timestamp: string): string {
  return `${timestamp.replace(' ', 'T')}.000Z`;
}

/**
 * Caminho da página como gravado: decodifica (até estabilizar, no máximo 3 vezes)
 * e corta em ?, #, ; e &, para que PIN ou token nunca entrem no registro.
 * Texto que não decodifica fica como veio.
 */
export function cleanRecordedPath(raw: string): string {
  let value = raw;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(value);
      if (next === value) break;
      value = next;
    } catch {
      break;
    }
  }
  return value.split(CUT)[0].slice(0, 200);
}

/** Caminho para a resposta: sem prefixo de idioma, só páginas conhecidas; o resto vira "/outra". */
export function visitPath(raw: string | null): string {
  const stripped = cleanRecordedPath(raw ?? '').replace(LOCALE_PREFIX, '');
  let page = stripped === '' || !stripped.startsWith('/') ? '/' : stripped;
  if (page.length > 1 && page.endsWith('/')) page = page.slice(0, -1);
  if (page === '/ref' || page.startsWith('/ref/')) return '/ref';
  return KNOWN_PAGES.has(page) ? page : '/outra';
}

/** Só o domínio de quem enviou a visita; null para o próprio site, IP ou texto sem formato de domínio. */
export function visitFrom(referrer: string | null): string | null {
  const host = (referrer ?? '').toLowerCase();
  if (host === '' || IPV4.test(host) || !DOMAIN.test(host)) return null;
  if (host === OWN_SITE_HOST || host.endsWith(`.${OWN_SITE_HOST}`)) return null;
  return host;
}

export function toVisit(row: PageViewRow): Visit {
  return {
    at: isoFromSql(row.timestamp),
    path: visitPath(row.path),
    locale: row.locale || null,
    device: row.device || null,
    system: null,
    browser: null,
    from: visitFrom(row.referrer),
    city: row.city || null,
    country: row.country || null
  };
}

/** Visitas mais recentes até o teto, em ordem crescente de hora. `rows` vem mais recente primeiro. */
export function buildRoomVisits(createdAt: string | null, rows: PageViewRow[], devices: number): RoomVisits {
  const truncated = rows.length > VISIT_LIMIT;
  const kept = rows.slice(0, VISIT_LIMIT).reverse().map(toVisit);
  return { createdAt, windowMinutes: VISIT_WINDOW_MINUTES, devices, truncated, visits: kept };
}
