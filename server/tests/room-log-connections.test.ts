// Conexões: o servidor diz quantas cada aparelho tem (kinds 3 e 4) e tira retratos.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RoomLog, ROOM_LOG_LIMITS } from '../src/room-log.js';
import { createLogHandler, type LogOp } from '../src/room-log-ops.js';
import type { LogChannel } from '../src/room-log-process.js';
import { RoomState } from '../src/state.js';

const START = Date.UTC(2026, 11, 25, 12);
let dir: string;
let now = START;
let broken = false;
let log: RoomLog;
const rooms = new Map<string, { rev: number; state: RoomState }>();

function inline(): LogChannel {
  const handle = createLogHandler(path.join(dir, 'room-log.db'));
  return {
    async request<T>(request: LogOp): Promise<T> {
      return (await handle(structuredClone(request))) as T;
    },
    restart() {},
    async terminate() {}
  };
}

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-conn-'));
  now = START;
  broken = false;
  rooms.clear();
  const handle = createLogHandler(path.join(dir, 'room-log.db'));
  const channel: LogChannel = {
    async request<T>(request: LogOp): Promise<T> {
      if (broken && (request.op === 'write' || request.op === 'purge')) throw new Error('disco');
      return (await handle(structuredClone(request))) as T;
    },
    restart() {},
    async terminate() {}
  };
  log = new RoomLog({
    file: path.join(dir, 'room-log.db'),
    now: () => now,
    freeBytes: () => 50 * 1024 ** 3,
    warn: () => undefined,
    flushMs: 3_600_000,
    channel,
    stateOf: (code) => {
      const room = rooms.get(code);
      return room ? { rev: room.rev, snapshot: room.state.getSnapshot() } : null;
    }
  });
  await log.ready();
});

afterEach(async () => {
  await log.close();
  rmSync(dir, { recursive: true, force: true });
});

function room(code: string) {
  rooms.set(code, { rev: 0, state: new RoomState() });
  log.roomCreated(code, 1, '');
}
function change(code: string) {
  const found = rooms.get(code)!;
  found.rev += 1;
  log.state(code, found.rev, found.state.getSnapshot());
}
/** [kind, rev, a, b] de cada evento da sala, na ordem. */
async function events(id = 1) {
  await log.flush();
  return ((await log.page(id, 0, 1000))?.events ?? []).map(([, , , kind, rev, a, b]) => [kind, rev, a, b]);
}
const kinds = async (id = 1) => (await events(id)).map((e) => e[0]);

/** [kind, dev, c, d] das entradas e saídas, e os kinds que zeram. */
async function links(id = 1) {
  await log.flush();
  return ((await log.page(id, 0, 100_000))?.events ?? []).filter((e) => [3, 4, 7, 10, 11].includes(e[3])).map(([, , dev, kind, , , , c, d]) => [kind, dev, c, d]);
}
const leave = (socket: string, reason = 'transport close') => log.leave(socket, reason, 0);
const drops = async () => (await log.flush(), (await log.detail(1))!.room.drops);

describe('contagem de conexões', () => {
  it('volta com a antiga aberta: c = 2, depois a saída diz que resta 1', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'center', 7, true);
    log.join('b', 'ABCD', 'center', 7, true);
    leave('a');
    leave('b');
    expect(await links()).toEqual([[3, 1, 1, 0], [3, 1, 2, 0], [4, 1, 2, 1], [4, 1, 2, 0]]);
  });

  it('sair e voltar dentro da pausa, e perder a rede antes dela: o retrato diz quem está', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'center', 7, true);
    log.join('b', 'ABCD', 'left', 8, true);
    log.join('c', 'ABCD', 'right', 9, true);
    leave('c');
    await log.setRecording(false);
    leave('a');
    log.join('a2', 'ABCD', 'center', 7, true);
    log.join('c2', 'ABCD', 'right', 9, true);
    const before = await drops();
    await log.setRecording(true);
    const all = await links();
    const after = all.slice(all.findIndex((e) => e[0] === 11) + 1);
    expect(after).toEqual(expect.arrayContaining([[3, 1, 1, 1], [3, 2, 1, 1], [3, 3, 1, 1]]));
    expect(after).toHaveLength(3);
    expect(await drops()).toBe(before);
  });

  it('registro novo após 6 h começa pelo retrato das cinco telas', async () => {
    room('ABCD');
    (['admin', 'display', 'left', 'center', 'right'] as const).forEach((role, i) => log.join(role, 'ABCD', role, i + 1, true));
    await log.flush();
    now += ROOM_LOG_LIMITS.idleMs + 1;
    change('ABCD');
    await log.flush();
    const events = (await log.page(2, 0, 100))!.events;
    expect(events.slice(0, 5).map((e) => [e[3], e[7], e[8]])).toEqual(Array.from({ length: 5 }, () => [3, 1, 1]));
    expect(events[5]![3]).toBe(1);
    expect((await log.detail(2))!.room.drops).toBe(0);
  });

  it('5 mil ações ao acaso: a contagem bate com os sockets abertos', async () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const roles = ['admin', 'display', 'left', 'center', 'right'] as const;
    const real = new Map<string, { code: string; role: number; tab: number | null }>();
    const codes = ['AAAA', 'BBBB'];
    codes.forEach(room);
    let recording = true;
    let next = 0;
    let compared = 0;

    async function check() {
      await log.flush();
      for (const code of codes) {
        const records = (await log.list({ code, limit: 100 }))!.rooms;
        if (records.length === 0) continue;
        const id = Math.max(...records.map((r) => r.id));
        const count = new Map<number, number>();
        for (const [, , dev, kind, , , , c, d] of (await log.page(id, 0, 100_000))!.events) {
          if (kind === 3) count.set(dev, c!);
          else if (kind === 4) count.set(dev, d!);
          else if (kind === 7 || kind === 10 || kind === 11) count.clear();
        }
        const devices = (await log.detail(id))!.devices;
        const got: Record<string, number> = {};
        for (const device of devices) {
          const open = count.get(device.dev) ?? 0;
          if (open) got[`${device.role}:${device.tab}`] = (got[`${device.role}:${device.tab}`] ?? 0) + open;
        }
        const want: Record<string, number> = {};
        for (const s of real.values()) if (s.code === code) want[`${s.role}:${s.tab}`] = (want[`${s.role}:${s.tab}`] ?? 0) + 1;
        expect(got).toEqual(want);
        compared += Object.keys(want).length;
      }
    }

    for (let i = 0; i < 5000; i++) {
      const action = rand(100);
      const open = [...real.keys()];
      if (action < 40 || open.length === 0) {
        const id = action < 4 && open.length ? open[rand(open.length)]! : `s${next++}`;
        const role = rand(5);
        const socket = { code: codes[rand(2)]!, role: role + 1, tab: rand(6) === 0 ? null : role * 10 + rand(2) };
        real.set(id, socket);
        log.join(id, socket.code, roles[role]!, socket.tab, true);
      } else if (action < 75) {
        const id = open[rand(open.length)]!;
        real.delete(id);
        leave(id, ['transport close', 'ping timeout', 'client namespace disconnect'][rand(3)]);
      } else if (action < 80) {
        change(codes[rand(2)]!);
      } else if (action < 82) {
        recording = !recording;
        await log.setRecording(recording);
      } else if (action < 83) {
        now += ROOM_LOG_LIMITS.idleMs + 1;
      } else now += rand(2000);
      if (i % 20 === 0) await log.flush();
      if (recording && i % 250 === 249) {
        change(codes[0]!);
        change(codes[1]!);
        await check();
      }
    }
    expect(compared).toBeGreaterThan(30);
  }, 60_000);

  it('reinício da API: as contagens recomeçam com as entradas', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'center', 7, true);
    await log.close();
    const second = new RoomLog({ file: path.join(dir, 'room-log.db'), now: () => now, flushMs: 3_600_000, channel: inline() });
    await second.ready();
    second.roomRestored('ABCD');
    second.join('b', 'ABCD', 'center', 7, true);
    await second.flush();
    const events = (await second.page(1, 0, 100))!.events.map((e) => [e[3], e[7], e[8]]);
    expect(events.slice(-2)).toEqual([[7, null, null], [3, 1, 0]]);
    await second.close();
  });
});
