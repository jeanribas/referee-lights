// Pausas da gravação: o registro diz quando parou, quando voltou e como a sala está.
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

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-pause-'));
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

describe('pausa manual', () => {
  it('no meio: 10 antes de parar, 11 com a duração e o estado completo na volta', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'admin', 1, true);
    change('ABCD');
    await log.setRecording(false);
    expect((await events()).at(-1)).toEqual([10, null, 1, null]);
    now += 5000;
    change('ABCD');
    change('ABCD');
    await log.setRecording(true);
    const all = await events();
    expect(all.slice(-3).map((e) => e.slice(0, 2))).toEqual([[11, 3], [3, null], [1, 3]]);
    expect(all.at(-3)![2]).toBe(1);
    expect(all.at(-3)![3]).toBe(5000);
  });

  it('até o fim da sala: fica o 10 e mais nada', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'admin', 1, true);
    await log.setRecording(false);
    change('ABCD');
    log.leave('a', 'transport close', 0);
    log.roomClosed('ABCD');
    expect(await kinds()).toEqual([3, 1, 10]);
  });

  it('sala criada na pausa começa quando a gravação volta, com o 11 na frente', async () => {
    await log.setRecording(false);
    room('ABCD');
    log.join('a', 'ABCD', 'admin', 1, true);
    now += 60_000;
    await log.setRecording(true);
    expect(await kinds()).toEqual([11, 3, 1]);
    expect((await log.detail(1))!.room.startedMs).toBe(now);
  });

  it('duas pausas: dois pares; sala sem tela conectada não recebe nada', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'admin', 1, true);
    room('EFGH');
    log.join('b', 'EFGH', 'admin', 2, true);
    log.leave('b', 'transport close', 0);
    for (let i = 0; i < 2; i++) {
      await log.setRecording(false);
      now += 1000;
      await log.setRecording(true);
    }
    expect(await kinds()).toEqual([3, 1, 10, 11, 3, 1, 10, 11, 3, 1]);
    expect(await kinds(2)).toEqual([3, 1, 4]);
  });

  it('quem caiu e voltou durante a pausa não vira queda', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'center', 7, true);
    log.join('o', 'ABCD', 'left', 8, true);
    await log.setRecording(false);
    log.leave('a', 'transport close', 0);
    log.join('b', 'ABCD', 'center', 7, true);
    log.leave('o', 'transport close', 0);
    await log.setRecording(true);
    log.join('p', 'ABCD', 'left', 8, true);
    await log.flush();
    expect((await log.detail(1))!.room.drops).toBe(0);
  });
});

describe('pausa por falha', () => {
  it('só o 11 (a = 2) com o estado, quando volta a gravar', async () => {
    room('ABCD');
    log.join('a', 'ABCD', 'admin', 1, true);
    await log.flush();
    broken = true;
    change('ABCD');
    for (let i = 0; i < ROOM_LOG_LIMITS.failedWrites; i++) await log.flush();
    expect(log.reason).toBe('failure');
    change('ABCD');
    broken = false;
    now += ROOM_LOG_LIMITS.pauseMs + 1;
    await log.flush();
    const all = await events();
    expect(all.map((e) => e[0])).not.toContain(10);
    const at = all.findIndex((e) => e[0] === 11);
    expect(all[at]!.slice(1, 3)).toEqual([2, 2]);
    expect(all[at + 1]![0]).toBe(3);
    expect(all[at + 2]!.slice(0, 2)).toEqual([1, 2]);
  });
});

describe('estado inicial e pausa', () => {
  it('quem entrou e saiu durante a pausa: a entrada seguinte ainda grava o estado', async () => {
    await log.setRecording(false);
    room('ABCD');
    log.join('a', 'ABCD', 'admin', 1, true);
    log.leave('a', 'transport close', 0);
    await log.setRecording(true);
    log.join('b', 'ABCD', 'admin', 1, true);
    expect(await kinds()).toEqual([3, 1]);
  });
});
