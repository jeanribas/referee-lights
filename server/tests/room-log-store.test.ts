import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isCorruption, RoomLogStore, type LogDevice, type LogEvent, type LogRoom } from '../src/room-log-store.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 25, 12);

let dir: string;
let file: string;
const stores: RoomLogStore[] = [];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-logstore-'));
  file = path.join(dir, 'room-log.db');
});

afterEach(() => {
  while (stores.length) stores.pop()?.close();
  rmSync(dir, { recursive: true, force: true });
});

function open(): RoomLogStore {
  const store = new RoomLogStore(file);
  stores.push(store);
  return store;
}

function room(code: string, lastMs = NOW, over: Partial<LogRoom> = {}): LogRoom {
  return {
    id: null, code, sessionId: null, startedMs: lastMs - 1000, lastMs, endedMs: null,
    events: 0, decisions: 0, screens: 0, firstUse: null, drops: 0, truncated: 0, ...over
  };
}

const event = (seq: number, kind = 1, dev = 0): LogEvent => ({ seq, t: seq * 10, dev, kind, rev: seq, a: 1, b: null, c: null, d: null });

const device: LogDevice = { dev: 1, role: 3, screen: 5, tab: 42, uses: 0, w: 390, h: 844, os: 1, osMajor: 17, rttMs: 40 };

describe('RoomLogStore', () => {
  it('grava, lê em páginas e retoma a sequência depois de reabrir', () => {
    const first = open();
    const r = room('ABCD');
    first.write([{ room: r, events: [event(1), event(2), event(3, 20, 1), event(4, 22, 1)], devices: [device] }]);
    expect(r.id).toBeGreaterThan(0);
    first.close();

    const store = open();
    const [log] = store.loadOpen(NOW - DAY);
    expect(log).toMatchObject({ serverEvents: 2, screenEvents: 2 });
    expect(log?.deviceEvents.get(1)).toBe(2);
    expect(log?.devices).toEqual([device]);
    expect(store.events(r.id as number, 2, 1)).toEqual([[3, 30, 1, 20, 3, 1, null, null, null]]);
  });

  it('não reabre sala encerrada nem parada', () => {
    const store = open();
    store.write([
      { room: room('ENDD', NOW, { endedMs: NOW }), events: [], devices: [] },
      { room: room('VELH', NOW - 2 * DAY), events: [], devices: [] }
    ]);
    expect(store.loadOpen(NOW - DAY)).toEqual([]);
  });

  it('apaga 31 dias e mantém 29', () => {
    const store = open();
    const old = room('OLDD', NOW - 31 * DAY);
    const recent = room('NEWW', NOW - 29 * DAY);
    store.write([
      { room: old, events: [event(1)], devices: [device] },
      { room: recent, events: [event(1)], devices: [] }
    ]);
    expect(store.prune(NOW - 30 * DAY)).toBe(1);
    expect(store.list({ limit: 10 }).map((r) => r.code)).toEqual(['NEWW']);
    expect(store.events(old.id as number, 0, 10)).toEqual([]);
    expect(store.devices(old.id as number)).toEqual([]);
  });

  it('a cópia do arquivo corrompido sai junto com o prazo de guarda', () => {
    writeFileSync(file, 'lixo '.repeat(2000));
    const store = open();
    store.prune(Date.now() - DAY);
    expect(existsSync(`${file}.corrupt`)).toBe(true);
    store.prune(Date.now() + DAY);
    expect(existsSync(`${file}.corrupt`)).toBe(false);
  });

  it('acima do limite de tamanho saem as mais antigas', () => {
    const store = open();
    const events = Array.from({ length: 3000 }, (_, i) => event(i + 1));
    for (let i = 0; i < 6; i++) store.write([{ room: room(`SAL${i}`, NOW + i), events, devices: [] }]);
    const limit = Math.round(store.usedBytes() / 2);
    expect(store.enforceLimit(limit)).toBeGreaterThan(0);
    expect(store.usedBytes()).toBeLessThanOrEqual(limit);
    const left = store.list({ limit: 10 }).map((r) => r.code);
    expect(left[0]).toBe('SAL5');
    expect(left).not.toContain('SAL0');
  });

  it('cheio, saem primeiro as salas sem decisão', () => {
    const store = open();
    const events = Array.from({ length: 3000 }, (_, i) => event(i + 1));
    store.write([{ room: room('DECI', NOW - DAY, { decisions: 3 }), events, devices: [] }]);
    store.write([{ room: room('NADA', NOW), events, devices: [] }]);
    store.enforceLimit(Math.round(store.usedBytes() * 0.7));
    expect(store.list({ limit: 10 }).map((r) => r.code)).toEqual(['DECI']);
  });

  it('a mesma entrega repetida não grava de novo', () => {
    const store = open();
    const r = room('ABCD', NOW, { decisions: 1 });
    const write = () => store.write([{ room: { ...r }, events: [event(1)], devices: [] }], { writer: 7, writeId: 1 });
    const [first] = write();
    expect(write()).toEqual([{ id: first!.id, devices: [] }]);
    expect(store.events(first!.id as number, 0, 10)).toHaveLength(1);
    expect(store.get(first!.id as number)).toMatchObject({ events: 1, decisions: 1 });
  });

  it('a limpeza anda em fatias, e dá para gravar entre elas', () => {
    const store = open();
    const events = Array.from({ length: 2500 }, (_, i) => event(i + 1));
    store.write([{ room: room('OLDD', NOW - 31 * DAY), events, devices: [] }]);
    let steps = 0;
    for (let step = store.purgeStep(NOW - 30 * DAY, 1e12); step.more; step = store.purgeStep(NOW - 30 * DAY, 1e12)) {
      steps += 1;
      store.write([{ room: room('LIVE', NOW), events: [event(1)], devices: [] }]);
    }
    expect(steps).toBe(3);
    expect(store.list({ limit: 10 }).map((r) => r.code)).toEqual(['LIVE']);
  });

  it('sala apagada enquanto em uso é recriada na gravação seguinte', () => {
    const store = open();
    const r = room('ABCD', NOW - 40 * DAY);
    store.write([{ room: r, events: [event(1)], devices: [] }]);
    const before = r.id;
    store.prune(NOW);
    store.write([{ room: r, events: [event(2)], devices: [] }]);
    expect(r.id).not.toBe(before);
    expect(store.events(r.id as number, 0, 10)).toHaveLength(1);
  });

  it('arquivo corrompido é renomeado e nasce outro', () => {
    writeFileSync(file, 'isto não é um banco sqlite, nem de longe. '.repeat(200));
    const store = open();
    expect(existsSync(`${file}.corrupt`)).toBe(true);
    store.write([{ room: room('ABCD'), events: [event(1)], devices: [] }]);
    expect(store.list({ limit: 1 })).toHaveLength(1);
  });

  it('banco travado não é tratado como corrompido', () => {
    const store = open();
    const lock = new Database(file);
    lock.exec('BEGIN EXCLUSIVE');
    // travado já na abertura: lança, sem renomear o arquivo
    expect(() => new RoomLogStore(file)).toThrow(/locked/);
    let caught: unknown;
    try {
      store.write([{ room: room('ABCD'), events: [event(1)], devices: [] }]);
    } catch (error) {
      caught = error;
    }
    expect((caught as { code?: string }).code).toMatch(/^SQLITE_BUSY/);
    expect(isCorruption(caught)).toBe(false);
    expect(existsSync(`${file}.corrupt`)).toBe(false);
    lock.exec('ROLLBACK');
    lock.close();
  });

  it('disco cheio lança sem deixar metade gravada nem atribuir id', () => {
    const store = open();
    store.write([{ room: room('BASE'), events: [event(1)], devices: [] }]);
    const raw = (store as unknown as { db: Database.Database }).db;
    const pages = raw.pragma('page_count', { simple: true }) as number;
    raw.pragma(`max_page_count = ${pages}`);
    const r = room('FULL');
    const events = Array.from({ length: 5000 }, (_, i) => event(i + 1));
    expect(() => store.write([{ room: r, events, devices: [] }])).toThrow(/full/i);
    expect(r.id).toBeNull();
    expect(store.list({ limit: 10 }).map((x) => x.code)).toEqual(['BASE']);
  });

  it('filtros da lista', () => {
    const store = open();
    store.write([
      { room: room('AAAA', NOW - 10 * DAY, { firstUse: 1 }), events: [], devices: [] },
      { room: room('BBBB', NOW, { drops: 2, firstUse: 0 }), events: [], devices: [] }
    ]);
    const codes = (filter: Partial<Parameters<RoomLogStore['list']>[0]>) =>
      store.list({ limit: 10, ...filter }).map((r) => r.code);
    expect(codes({})).toEqual(['BBBB', 'AAAA']);
    expect(codes({ first: true })).toEqual(['AAAA']);
    expect(codes({ drops: true })).toEqual(['BBBB']);
    expect(codes({ code: 'AAAA' })).toEqual(['AAAA']);
    expect(codes({ from: NOW - DAY })).toEqual(['BBBB']);
    expect(codes({ to: NOW - DAY })).toEqual(['AAAA']);
    expect(codes({ before: store.list({ limit: 1 })[0]?.id as number })).toEqual(['AAAA']);
    expect(codes({ limit: 1 })).toEqual(['BBBB']);
    expect(codes({ code: "' OR 1=1 --" })).toEqual([]);
  });

  it('só há duas colunas de texto', () => {
    const store = open();
    const raw = (store as unknown as { db: Database.Database }).db;
    const tables = ['room_log', 'room_log_device', 'room_log_event'];
    const text = tables.flatMap((table) =>
      (raw.pragma(`table_info(${table})`) as Array<{ name: string; type: string }>)
        .filter((column) => column.type !== 'INTEGER')
        .map((column) => `${table}.${column.name}`)
    );
    expect(text).toEqual(['room_log.room_code', 'room_log.instance_id']);
  });
});
