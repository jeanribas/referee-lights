// Pontos da revisão sobre o arquivo: limpeza sem travar o processo, duas
// instâncias, reenvio após reinício, arquivo apagado e registro recriado.
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RoomLog } from '../src/room-log.js';
import { RoomLogStore } from '../src/room-log-store.js';

const START = Date.UTC(2026, 11, 25, 12);
const DAY = 86_400_000;
const IP = '203.0.113.9';
let dir: string;
let file: string;
let now = START;
const logs: RoomLog[] = [];

async function create(): Promise<RoomLog> {
  const log = new RoomLog({ file, now: () => now, freeBytes: () => 50 * 1024 ** 3, flushMs: 3_600_000 });
  logs.push(log);
  await log.ready();
  return log;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-file-'));
  file = path.join(dir, 'room-log.db');
  now = START;
});

afterEach(async () => {
  while (logs.length) await logs.pop()?.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Maior intervalo sem o processo rodar um timer, enquanto `work` acontece. */
async function longestStall(work: () => Promise<unknown>): Promise<number> {
  let last = performance.now();
  let worst = 0;
  const timer = setInterval(() => {
    const at = performance.now();
    worst = Math.max(worst, at - last);
    last = at;
  }, 2);
  await new Promise((r) => setTimeout(r, 20));
  last = performance.now();
  worst = 0;
  await work();
  await new Promise((r) => setTimeout(r, 20));
  clearInterval(timer);
  return worst;
}

describe('1: limpeza', () => {
  it('apagar 40 salas grandes não para o processo', async () => {
    const store = new RoomLogStore(file);
    const events = Array.from({ length: 21_600 }, (_, i) => ({ t: i, dev: 1, kind: 21, rev: i, a: 1, b: 2, c: 3, d: 0 }));
    for (let r = 0; r < 40; r++) {
      store.write([
        {
          room: {
            id: null, code: `R${r}`, sessionId: null, startedMs: START - 31 * DAY, lastMs: START - 31 * DAY + r,
            endedMs: START - 31 * DAY, events: 0, decisions: 1, screens: 0, firstUse: null, drops: 0, truncated: 0
          },
          devices: [],
          events: events.map((e, i) => ({ seq: i + 1, ...e }))
        }
      ]);
    }
    store.close();

    let log!: RoomLog;
    const stall = await longestStall(async () => {
      log = await create();
      await log.maintain();
    });
    expect((await log.list({ limit: 100 })).rooms).toEqual([]);
    console.log(`limpeza de 40 salas: maior parada do processo ${stall.toFixed(0)} ms`);
    expect(stall).toBeLessThan(200);
  }, 120_000);
});

const events = async (log: RoomLog, id = 1) => (await log.page(id, 0, 1000))!.events;

describe('6: duas instâncias no mesmo arquivo', () => {
  it('não perde evento nem sobrescreve o contador', async () => {
    const a = await create();
    a.roomCreated('ABCD', 1, IP);
    a.join('a', 'ABCD', 'left', 1, true, IP);
    await a.flush();
    const b = await create();
    b.roomRestored('ABCD');
    now += 100;
    for (let i = 0; i < 5; i++) a.command('a', 'ABCD', 'ref:vote', 1, 'ok', i + 1, IP);
    b.join('b', 'ABCD', 'left', 1, true, IP);
    await b.flush();
    await a.flush();
    const list = await events(b);
    expect(list).toHaveLength(8);
    expect(list.filter((e) => e[3] === 2)).toHaveLength(5);
    expect(list.map((e) => e[0])).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await b.detail(1))!.room.events).toBe(8);
  });
});

describe('10: lote reenviado depois do reinício', () => {
  it('não entra duas vezes', async () => {
    const a = await create();
    a.join('a', 'ABCD', 'left', 1, true, IP);
    const batch = { n: 4, s: now, tab: 1, e: [[22, 0, null, 1, 5, 5, 0]] };
    a.batch('a', batch, IP);
    await a.close();
    const b = await create();
    b.join('b', 'ABCD', 'left', 1, true, IP);
    expect(b.batch('b', batch, IP)).toEqual({ ok: true });
    b.batch('b', { ...batch, n: 5 }, IP);
    await b.flush();
    expect((await events(b)).filter((e) => e[3] === 22)).toHaveLength(2);
  });
});

describe('8: arquivo apagado com o processo no ar', () => {
  it('reabre e volta a gravar no disco', async () => {
    const log = await create();
    log.join('a', 'ABCD', 'left', 1, true, IP);
    await log.flush();
    for (const name of readdirSync(dir)) rmSync(path.join(dir, name));
    log.linksRotated('ABCD');
    await log.flush();
    expect(existsSync(file)).toBe(true);
    const { rooms } = await log.list({ limit: 10 });
    expect(rooms).toHaveLength(1);
    expect((await log.detail(rooms[0]!.id as number))!.devices).toHaveLength(1);
  });
});

describe('2ª revisão: resposta da gravação perdida', () => {
  it('a repetição devolve o mapa de aparelhos, sem duplicar', () => {
    const store = new RoomLogStore(file);
    const room = () => ({
      id: null, code: 'ABCD', sessionId: null, startedMs: START, lastMs: START, endedMs: null,
      events: 1, decisions: 0, screens: 0, firstUse: null, drops: 0, truncated: 0
    });
    const device = (dev: number) => ({
      dev, role: 3, screen: null, tab: null, uses: null, w: null, h: null, os: null, osMajor: null, rttMs: null
    });
    store.write([{ room: room(), events: [], devices: [device(1)] }]);
    // outro processo ocupa os mesmos números de quem grava: o banco renumera
    const again = () =>
      store.write([{ room: room(), events: [], devices: [{ ...device(1), role: 4 }, { ...device(2), role: 4 }] }], {
        writer: 9,
        writeId: 1
      });
    const [first] = again();
    const [replayed] = again();
    expect(first!.devices).toHaveLength(2);
    expect(replayed).toEqual(first);
    expect(store.devices(first!.id as number)).toHaveLength(3);
    store.close();
  });
});

describe('12: registro apagado enquanto em uso', () => {
  it('volta com os aparelhos já conhecidos', async () => {
    const log = await create();
    log.join('a', 'ABCD', 'left', 1, true, IP);
    log.join('b', 'ABCD', 'admin', 2, true, IP);
    await log.flush();
    const other = new RoomLogStore(file);
    other.prune(START + DAY);
    other.close();
    log.linksRotated('ABCD');
    await log.flush();
    const { rooms } = await log.list({ limit: 10 });
    expect((await log.detail(rooms[0]!.id as number))!.devices).toHaveLength(2);
  });
});
