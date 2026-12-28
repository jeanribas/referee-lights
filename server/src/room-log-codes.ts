// Contrato do histórico da sala: tudo é número. Códigos, estado compactado e
// validação do lote `screen:log` (entrada de cliente, portanto hostil).
import type { AppState, CardValue, Judge, Locale } from './state.js';

export const KIND = {
  state: 1,
  command: 2,
  join: 3,
  leave: 4,
  refused: 5,
  linksRotated: 6,
  restart: 7,
  lost: 8,
  closed: 9,
  /** A gravação parou (`a` = 1 manual) e voltou (`a` = 1 manual, 2 falha; `b` = ms). */
  stopped: 10,
  resumed: 11,
  pageOpen: 20,
  shown: 21,
  touch: 22,
  field: 23,
  window: 24,
  visible: 25,
  connection: 26,
  scroll: 27,
  mouse: 28,
  resize: 29,
  beforeRoom: 30,
  awake: 31,
  /** A tela descartou eventos (`a` = quantos) por falta de memória ou de rede. */
  screenLost: 32
} as const;

/** `a` do kind 20: a tela aberta (legenda e cronômetro se registram como `display`). */
export const SCREEN = { admin: 1, display: 2, legend: 3, timer: 4, referee: 5 } as const;

/** `a` do toque (kind 22). 0 = fora de botão ou campo. */
export const BUTTON = {
  none: 0,
  // admin e cronômetro
  timerStart: 1,
  timerStop: 2,
  timerReset: 3,
  timerSet: 4,
  // intervalo
  intervalSet: 5,
  intervalStart: 6,
  intervalPause: 7,
  intervalReset: 8,
  confirmIntervalStart: 9,
  confirmIntervalReset: 10,
  cancel: 11,
  // QR
  qrOpen: 12,
  qrClose: 13,
  qrTarget: 14,
  qrNewLinks: 15,
  // admin, demais
  language: 18,
  keyRelayConfig: 19,
  keyRelayToggle: 20,
  fieldTimerMinutes: 21,
  fieldHours: 22,
  fieldMinutes: 23,
  fieldSeconds: 24,
  fullscreen: 30,
  // árbitro
  goodLift: 40,
  card1: 41,
  card2: 42,
  card3: 43,
  refStart: 44,
  refPause: 45,
  refReset: 46,
  // legenda
  legendMenu: 50,
  legendPlaceholders: 51,
  legendFrame: 52,
  legendDigits: 53,
  legendDone: 54,
  legendOption: 55
} as const;

/** `a` do campo numérico (kind 23); o valor vai em `b`, vezes 100. */
export const FIELD = { timerMinutes: 1, intervalHours: 2, intervalMinutes: 3, intervalSeconds: 4 } as const;

/** `a` da janela (kind 24); `b` 1 aberta, 0 fechada; `c` é a confirmação aberta. */
export const OVERLAY = { qr: 1, confirm: 2, menu: 3, fullscreen: 4 } as const;
export const CONFIRMATION = { intervalStart: 1, intervalReset: 2 } as const;

/** `a` dos kinds 27 a 29. */
export const AREA = { page: 0, menu: 1, qr: 2 } as const;
/** `a` do kind 30 (antes da sala): `b` ms na tela de entrada, `c` erros vistos. */
export const ENTRY = { created: 1, joined: 2 } as const;

export const PAUSE_REASON = { manual: 1, failure: 2 } as const;

export const ROLE_CODE = { admin: 1, display: 2, left: 3, center: 4, right: 5 } as const;
export type RoleName = keyof typeof ROLE_CODE;

export const COMMAND = {
  'ref:vote': 1,
  'ref:card': 2,
  'admin:ready': 3,
  'admin:release': 4,
  'admin:clear': 5,
  'timer:start': 6,
  'timer:stop': 7,
  'timer:reset': 8,
  'timer:set': 9,
  'interval:start': 10,
  'interval:stop': 11,
  'interval:reset': 12,
  'interval:set': 13,
  'interval:show': 14,
  'interval:hide': 15,
  'locale:change': 16,
  'legend:config': 17,
  // Ação que não deu para reconhecer (payload inválido)
  'timer:unknown': 18,
  'interval:unknown': 19
} as const;
export type CommandName = keyof typeof COMMAND;

export const RESULT: Record<string, number> = {
  ok: 0,
  invalid_payload: 1,
  not_authorised: 2,
  invalid_token: 3,
  invalid_pin: 4,
  room_not_found: 5,
  unknown_action: 6,
  rate_limited: 7
};

export const REFUSAL = { pin: 1, link: 2, blocked: 3 } as const;

export const LEAVE_REASON: Record<string, number> = {
  'ping timeout': 1,
  'transport close': 2,
  'transport error': 3,
  'client namespace disconnect': 4,
  'server namespace disconnect': 5,
  'server shutting down': 6,
  'parse error': 7,
  reregister: 8
};

const LOCALES: Locale[] = ['pt-BR', 'en-US', 'es-ES'];
const JUDGES: Judge[] = ['left', 'center', 'right'];

export function localeCode(locale: unknown): number | null {
  const index = LOCALES.indexOf(locale as Locale);
  return index < 0 ? null : index;
}

export function voteCode(vote: unknown): number {
  return vote === 'white' ? 1 : vote === 'red' ? 2 : 0;
}

export type CompactableState = Pick<
  AppState,
  'phase' | 'votes' | 'cards' | 'running' | 'connected' | 'intervalRunning' | 'intervalVisible' | 'locale'
>;

/**
 * 24 bits: fase (0), votos (1-6), cartões (7-15), cronômetro (16), conectados
 * (17-19), intervalo rodando (20) e visível (21), idioma (22-23).
 */
export function packState(state: CompactableState): number {
  let bits = state.phase === 'revealed' ? 1 : 0;
  JUDGES.forEach((judge, i) => {
    bits |= voteCode(state.votes[judge]) << (1 + i * 2);
    for (const card of state.cards[judge]) {
      if (card !== null) bits |= 1 << (7 + i * 3 + (card - 1));
    }
    if (state.connected[judge]) bits |= 1 << (17 + i);
  });
  if (state.running) bits |= 1 << 16;
  if (state.intervalRunning) bits |= 1 << 20;
  if (state.intervalVisible) bits |= 1 << 21;
  bits |= (localeCode(state.locale) ?? 0) << 22;
  return bits;
}

export function unpackState(bits: number): CompactableState {
  const votes = {} as CompactableState['votes'];
  const cards = {} as CompactableState['cards'];
  const connected = {} as CompactableState['connected'];
  JUDGES.forEach((judge, i) => {
    votes[judge] = ([null, 'white', 'red'] as const)[(bits >> (1 + i * 2)) & 3] ?? null;
    cards[judge] = ([1, 2, 3] as CardValue[]).filter((card) => bits & (1 << (7 + i * 3 + (card as number) - 1)));
    connected[judge] = Boolean(bits & (1 << (17 + i)));
  });
  return {
    phase: bits & 1 ? 'revealed' : 'idle',
    votes,
    cards,
    connected,
    running: Boolean(bits & (1 << 16)),
    intervalRunning: Boolean(bits & (1 << 20)),
    intervalVisible: Boolean(bits & (1 << 21)),
    locale: LOCALES[(bits >> 22) & 3] ?? 'pt-BR'
  };
}

export const BATCH_LIMITS = {
  events: 120,
  bytes: 4 * 1024,
  // toque e queda esperam a rede voltar
  maxAgeMs: 2 * 3_600_000,
  /** Quanto o relógio de um aparelho pode puxar um evento para trás. */
  maxSkewMs: 15 * 60_000
} as const;

export interface ScreenEvent {
  kind: number;
  age: number;
  rev: number | null;
  a: number | null;
  b: number | null;
  c: number | null;
  d: number | null;
}

export interface ScreenBatch {
  n: number;
  s: number;
  tab: number;
  rtt: number | null;
  os: number | null;
  osv: number | null;
  events: ScreenEvent[];
}

const HEADER_KEYS = new Set(['n', 's', 'tab', 'rtt', 'os', 'osv', 'e']);
const ADMIN_ONLY: number[] = [KIND.scroll, KIND.mouse, KIND.beforeRoom];
const INT32 = 2 ** 31 - 1;
const BUTTON_CODES = new Set<number>(Object.values(BUTTON));

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Hora do aparelho em ms. */
export function isDeviceTime(value: unknown): value is number {
  return isInt(value, 0, 1e14);
}

export function isTabId(value: unknown): value is number {
  return isInt(value, 0, 0xffffffff);
}

function parseEvent(raw: unknown, role: RoleName): ScreenEvent | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 7) return null;
  const [kind, age, ...rest] = raw as unknown[];
  if (!isInt(kind, KIND.pageOpen, KIND.screenLost)) return null;
  if (ADMIN_ONLY.includes(kind) && role !== 'admin') return null;
  if (kind === KIND.field && role !== 'admin' && role !== 'display') return null;
  if (!isInt(age, 0, BATCH_LIMITS.maxAgeMs)) return null;

  const values: Array<number | null> = [];
  for (let i = 0; i < 5; i++) {
    const value = rest[i];
    if (value === undefined || value === null) values.push(null);
    else if (isInt(value, -INT32, INT32)) values.push(value);
    else return null;
  }
  const [rev, a, , c, d] = values;
  let b = values[2];

  const oneOf = (v: number | null, table: Record<string, number>) => v !== null && Object.values(table).includes(v);
  const flag = (v: number | null) => v === 0 || v === 1;
  if (kind === KIND.pageOpen && !oneOf(a, SCREEN)) return null;
  // só "já usou": nada que conte ou ligue salas
  if (kind === KIND.pageOpen && b !== null) b = b > 0 ? 1 : 0;
  if (kind === KIND.screenLost && !(a !== null && a > 0)) return null;
  if (kind === KIND.field && (!oneOf(a, FIELD) || b === null)) return null;
  if (kind === KIND.window && (!oneOf(a, OVERLAY) || !flag(b) || (c !== null && !oneOf(c, CONFIRMATION)))) return null;
  if ((kind === KIND.scroll || kind === KIND.mouse || kind === KIND.resize) && !oneOf(a, AREA)) return null;
  if (kind === KIND.beforeRoom && !oneOf(a, ENTRY)) return null;
  if (kind === KIND.shown && (rev === null || rev < 0)) return null;
  if (kind === KIND.touch) {
    const inRange = (v: number | null) => v !== null && v >= 0 && v <= 1000;
    if (a === null || !BUTTON_CODES.has(a) || !inRange(b) || !inRange(c) || (d !== null && !flag(d))) return null;
  }
  return { kind, age, rev, a, b, c, d };
}

/** Lote inteiro válido ou `null`: nada é aceito pela metade. */
export function parseScreenBatch(input: unknown, role: RoleName): ScreenBatch | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  if (JSON.stringify(input).length > BATCH_LIMITS.bytes) return null;
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some((key) => !HEADER_KEYS.has(key))) return null;
  const { n, s, tab, rtt, os, osv, e } = raw;
  if (!isInt(n, 0, INT32) || !isDeviceTime(s) || !isTabId(tab)) return null;
  const optional = (value: unknown, max: number) => value === undefined || value === null || isInt(value, 0, max);
  if (!optional(rtt, 60_000) || !optional(os, 9) || !optional(osv, 999)) return null;
  if (!Array.isArray(e) || e.length < 1 || e.length > BATCH_LIMITS.events) return null;

  const events: ScreenEvent[] = [];
  for (const item of e) {
    const event = parseEvent(item, role);
    if (!event) return null;
    events.push(event);
  }
  return {
    n,
    s,
    tab,
    rtt: (rtt as number | undefined) ?? null,
    os: (os as number | undefined) ?? null,
    osv: (osv as number | undefined) ?? null,
    events
  };
}
