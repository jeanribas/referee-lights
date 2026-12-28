import { describe, expect, it } from 'vitest';

import { packState, parseScreenBatch, unpackState, type CompactableState, BUTTON, FIELD, OVERLAY, CONFIRMATION } from '../src/room-log-codes.js';

const state: CompactableState = {
  phase: 'revealed',
  votes: { left: 'white', center: 'red', right: null },
  cards: { left: [], center: [1, 3], right: [] },
  running: true,
  connected: { left: true, center: false, right: true },
  intervalRunning: true,
  intervalVisible: true,
  locale: 'es-ES'
};

describe('estado compactado', () => {
  it('ida e volta', () => {
    const bits = packState(state);
    expect(bits).toBeGreaterThan(0);
    expect(bits).toBeLessThan(2 ** 24);
    expect(unpackState(bits)).toEqual(state);
  });

  it('todos os extremos cabem em 24 bits', () => {
    const full: CompactableState = {
      ...state,
      votes: { left: 'red', center: 'red', right: 'red' },
      cards: { left: [1, 2, 3], center: [1, 2, 3], right: [1, 2, 3] },
      connected: { left: true, center: true, right: true }
    };
    expect(packState(full)).toBeLessThan(2 ** 24);
    expect(unpackState(packState(full))).toEqual(full);
  });
});

const batch = (e: unknown[], extra: Record<string, unknown> = {}) => ({ n: 1, s: 1_000_000, tab: 7, e, ...extra });

describe('parseScreenBatch', () => {
  it('aceita um lote válido e completa o que falta com null', () => {
    const parsed = parseScreenBatch(batch([[20, 500, null, 5, 0, 390, 844]], { rtt: 40, os: 1, osv: 17 }), 'left');
    expect(parsed).toMatchObject({ n: 1, tab: 7, rtt: 40, os: 1, osv: 17 });
    expect(parsed?.events[0]).toEqual({ kind: 20, age: 500, rev: null, a: 5, b: 0, c: 390, d: 844 });
    expect(parseScreenBatch(batch([[25, 0, null, 1]]), 'display')?.events[0]).toMatchObject({ a: 1, b: null });
  });

  it('aceita 120 eventos e recusa 121', () => {
    const events = (n: number) => Array.from({ length: n }, () => [25, 0, null, 1]);
    expect(parseScreenBatch(batch(events(120)), 'left')).not.toBeNull();
    expect(parseScreenBatch(batch(events(121)), 'left')).toBeNull();
  });

  it.each([
    ['não é objeto', 'x'],
    ['nulo', null],
    ['lista', []],
    ['sem eventos', batch([])],
    ['eventos não é lista', { n: 1, s: 1, tab: 1, e: 'x' }],
    ['evento não é lista', batch(['x'])],
    ['texto no valor', batch([[25, 0, null, 'abc']])],
    ['NaN', batch([[25, 0, null, Number.NaN]])],
    ['infinito', batch([[25, 0, null, Infinity]])],
    ['fração', batch([[25, 0, null, 1.5]])],
    ['grande demais', batch([[25, 0, null, 2 ** 40]])],
    ['objeto no valor', batch([[25, 0, null, { $gt: 1 }]])],
    ['campos demais', batch([[25, 0, 1, 1, 1, 1, 1, 1]])],
    ['idade negativa', batch([[25, -1]])],
    ['idade acima de 2 h', batch([[25, 2 * 3_600_000 + 1]])],
    ['kind desconhecido', batch([[99, 0]])],
    ['kind do servidor', batch([[2, 0, 1, 1]])],
    ['tela mostrou sem rev', batch([[21, 0, null, 10]])],
    ['toque fora da faixa', batch([[22, 0, null, 1, 2000, 1, 0]])],
    ['tela aberta sem tipo', batch([[20, 0]])],
    ['campo extra no cabeçalho (roomId alheio)', batch([[25, 0]], { roomId: 'ABCD' })],
    ['texto no cabeçalho', batch([[25, 0]], { s: 'agora' })],
    ['tab negativo', batch([[25, 0]], { tab: -1 })],
    ['rtt enorme', batch([[25, 0]], { rtt: 61_000 })]
  ])('recusa: %s', (_name, input) => {
    expect(parseScreenBatch(input, 'left')).toBeNull();
  });

  it('recusa lote acima de 4 KB', () => {
    const big = Array.from({ length: 120 }, () => [29, 899_999, 2_000_000_000, 2_000_000_000, 2_000_000_000, 1, 1]);
    expect(parseScreenBatch(batch(big), 'admin')).toBeNull();
  });

  it('kind de admin vindo de árbitro ou display é recusado', () => {
    for (const kind of [27, 28, 30]) {
      expect(parseScreenBatch(batch([[kind, 0, null, 1, 1]]), 'left')).toBeNull();
      expect(parseScreenBatch(batch([[kind, 0, null, 1, 1]]), 'display')).toBeNull();
      expect(parseScreenBatch(batch([[kind, 0, null, 1, 1]]), 'admin')).not.toBeNull();
    }
    expect(parseScreenBatch(batch([[23, 0, null, 1, 6000]]), 'center')).toBeNull();
    expect(parseScreenBatch(batch([[23, 0, null, 1, 6000]]), 'display')).not.toBeNull();
  });
});

describe('tabela de códigos das telas', () => {
  const batch = (e: unknown[]) => parseScreenBatch({ n: 1, s: 1000, tab: 1, e: [e] }, 'admin');

  it('aceita cada código da tabela', () => {
    for (const code of Object.values(BUTTON)) expect(batch([22, 0, null, code, 1, 1, 0])).not.toBeNull();
    for (const code of Object.values(FIELD)) expect(batch([23, 0, null, code, 150])).not.toBeNull();
    for (const code of Object.values(OVERLAY)) expect(batch([24, 0, null, code, 1])).not.toBeNull();
    for (const code of Object.values(CONFIRMATION)) expect(batch([24, 0, null, 2, 1, code])).not.toBeNull();
  });

  it.each([
    ['botão fora da tabela', [22, 0, null, 999, 1, 1, 0]],
    ['campo fora da tabela', [23, 0, null, 9, 1]],
    ['campo sem valor', [23, 0, null, 1]],
    ['janela fora da tabela', [24, 0, null, 7, 1]],
    ['confirmação fora da tabela', [24, 0, null, 2, 1, 9]],
    ['área desconhecida', [27, 0, null, 8, 1]],
    ['entrada desconhecida', [30, 0, null, 3, 1]],
    ['tela desconhecida', [20, 0, null, 6]]
  ])('recusa %s', (_name, event) => {
    expect(batch(event)).toBeNull();
  });
});

describe('revisão das telas', () => {
  const one = (e: unknown[]) => parseScreenBatch({ n: 1, s: 1000, tab: 1, e: [e] }, 'admin')?.events[0];
  it('uses vira 0 ou 1', () => {
    expect(one([20, 0, null, 1, 57])).toMatchObject({ b: 1 });
    expect(one([20, 0, null, 1, 0])).toMatchObject({ b: 0 });
  });
  it('aceita a perda contada pela tela e recusa contagem vazia', () => {
    expect(one([32, 0, null, 4])).toMatchObject({ kind: 32, a: 4 });
    expect(one([32, 0, null, 0])).toBeUndefined();
    expect(one([22, 3_600_000, null, 40, 1, 1, 0])).toBeDefined();
  });
});
