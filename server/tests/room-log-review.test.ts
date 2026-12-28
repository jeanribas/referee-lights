// Pontos levantados na revisão: limite por IP, fila, vagas, quedas, registro
// novo após 6 h, relógio e disco cheio.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { LogOp } from '../src/room-log-ops.js';
import type { LogChannel } from '../src/room-log-process.js';
import { RoomLog, ROOM_LOG_LIMITS } from '../src/room-log.js';
import { RoomState } from '../src/state.js';

const START = Date.UTC(2026, 11, 25, 12);
const IP = '203.0.113.9';
let dir: string;
let now = START;
let free = 50 * 1024 ** 3;
const logs: RoomLog[] = [];

function create(): RoomLog {
  const log = new RoomLog({ file: path.join(dir, 'room-log.db'), now: () => now, freeBytes: () => free, flushMs: 3_600_000 });
  logs.push(log);
  return log;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-review-'));
  now = START;
  free = 50 * 1024 ** 3;
});

afterEach(async () => {
  while (logs.length) await logs.pop()?.close();
  rmSync(dir, { recursive: true, force: true });
});

const ipCount = (log: RoomLog, ip: string) =>
  (log as unknown as { ipUse: Map<string, { count: number }> }).ipUse.get(ip)?.count ?? 0;

async function rooms(log: RoomLog) {
  await log.flush();
  return (await log.list({ limit: 100 })).rooms;
}
async function events(log: RoomLog, id = 1) {
  await log.flush();
  return (await log.page(id, 0, 100_000))?.events ?? [];
}
const times = async (log: RoomLog, kind: number) => (await events(log)).filter((e) => e[3] === kind).map((e) => e[1]);

describe('2: tudo o que é gravado conta no limite por IP', () => {
  it('entrada, saída, estado e comando', async () => {
    const log = create();
    const state = new RoomState();
    log.roomCreated('ABCD', 1, IP);
    log.join('a', 'ABCD', 'left', 1, true, IP);
    log.state('ABCD', 1, state.getSnapshot());
    log.command('a', 'ABCD', 'ref:vote', 1, 'ok', 1, IP);
    log.leave('a', 'transport close', 0);
    expect(ipCount(log, IP)).toBe(4);
    state.destroy();
  });

  it('IP estourado não grava mais nada, nem entrada, saída ou estado', async () => {
    const log = create();
    const state = new RoomState();
    const use = (log as unknown as { ipUse: Map<string, { day: number; count: number }> }).ipUse;
    use.set(IP, { day: Math.floor(now / 86_400_000), count: ROOM_LOG_LIMITS.eventsPerIpPerDay });
    log.roomCreated('ABCD', 1, IP);
    for (let i = 0; i < 20; i++) {
      log.join('a', 'ABCD', 'left', 1, true, IP);
      log.state('ABCD', i + 1, state.getSnapshot());
      log.leave('a', 'transport close', 0);
    }
    expect(await rooms(log)).toEqual([]);
    state.destroy();
  });

  it('um IP com 80 telas próprias não tira registro da sala legítima', async () => {
    const log = create();
    const state = new RoomState();
    log.join('legit', 'LEGT', 'left', 1, true, '1.1.1.1');
    await log.flush();
    for (let r = 0; r < 2; r++) for (let i = 0; i < 40; i++) log.join(`x${r}_${i}`, `ATK${r}`, 'left', i, true, IP);
    await log.flush();
    const flood = Array.from({ length: 120 }, () => [26, 0, null, 1]);
    let sent = 0;
    for (let second = 1; second <= 20; second++) {
      now += 1000;
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < 40; i++) log.batch(`x${r}_${i}`, { n: second, s: now, tab: i, e: flood }, IP);
      }
      log.state('LEGT', ++sent, state.getSnapshot());
      log.command('legit', 'LEGT', 'ref:vote', 1, 'ok', sent, '1.1.1.1');
      if (second % 2 === 0) await log.flush();
    }
    const legit = (await rooms(log)).find((r) => r.code === 'LEGT')!;
    expect(legit.events).toBe(1 + 40);
    state.destroy();
  });
});

describe('3: quedas', () => {
  const drops = async (log: RoomLog) => (await rooms(log))[0]!.drops;

  it('a mesma aba volta com a conexão antiga ainda aberta: conta uma', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    now += 20_000;
    log.join('b', 'ABCD', 'left', 5, true, IP);
    now += 25_000;
    log.leave('a', 'ping timeout', 45_000);
    log.command('b', 'ABCD', 'ref:vote', 1, 'ok', 1, IP);
    expect(await drops(log)).toBe(1);
  });

  it('a antiga sai por falta de sinal com outra viva: conta, mesmo que a volta tenha sido pela aba', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', null, true, IP);
    log.join('b', 'ABCD', 'left', null, true, IP);
    log.leave('a', 'ping timeout', 45_000);
    log.command('b', 'ABCD', 'ref:vote', 1, 'ok', 1, IP);
    expect(await drops(log)).toBe(1);
  });

  it('tela antiga, sem aba, só recarregando não conta', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', null, true, IP);
    now += 1000;
    log.leave('a', 'transport close', 0);
    now += 1000;
    log.join('b', 'ABCD', 'left', null, true, IP);
    expect(await drops(log)).toBe(0);
  });
});

describe('4: vagas em memória', () => {
  it('sala criada e sem evento não ocupa vaga', () => {
    const log = create();
    for (let i = 0; i < 50; i++) log.roomCreated(`Z${i}`, null, IP);
    expect((log as unknown as { entries: Map<string, unknown> }).entries.size).toBe(0);
  });

  it('sala com tela conectada não é despejada; as paradas saem pela última atividade', async () => {
    const log = create();
    log.roomCreated('LEGT', 1, IP);
    log.join('a', 'LEGT', 'left', 1, true, IP);
    log.join('adm', 'LEGT', 'admin', 2, true, IP);
    await log.flush();
    for (let i = 0; i < ROOM_LOG_LIMITS.rooms + 50; i++) {
      log.linksRotated(`Z${i}`);
      if (i % 1000 === 0) await log.flush();
    }
    log.command('adm', 'LEGT', 'admin:ready', null, 'ok', 3, IP);
    await log.flush();
    const legit = (await log.list({ code: 'LEGT', limit: 10 })).rooms;
    expect(legit).toHaveLength(1);
    expect(legit[0]).toMatchObject({ sessionId: 1, screens: 2, events: 3 });
    expect((log as unknown as { entries: Map<string, unknown> }).entries.size).toBeLessThanOrEqual(ROOM_LOG_LIMITS.rooms);
  }, 30_000);
});

describe('5: registro novo depois de 6 h', () => {
  it('leva as conexões e os aparelhos, e encerra o antigo', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 1, true, IP);
    log.join('adm', 'ABCD', 'admin', 2, true, IP);
    await log.flush();
    now += ROOM_LOG_LIMITS.idleMs + 1000;
    log.command('a', 'ABCD', 'ref:vote', 1, 'ok', 3, IP);
    log.leave('a', 'ping timeout', 45_000);
    const [fresh, old] = await rooms(log);
    expect(old).toMatchObject({ endedMs: START, live: false });
    expect(fresh).toMatchObject({ screens: 2, live: true, endedMs: null });
    const list = await events(log, fresh!.id as number);
    // o registro novo começa pelo retrato de quem está conectado
    expect(list.map((e) => [e[2], e[3]])).toEqual([
      [1, 3],
      [2, 3],
      [1, 2],
      [1, 4]
    ]);
  });
});

describe('9: relógio e toque', () => {
  const sender = (log: RoomLog) => {
    const real: number[] = [];
    return {
      real,
      send(n: number, up: number) {
        now += 5000;
        const s = now;
        // o que aconteceu 5 s antes do envio (a idade afasta o teto da hora de chegada)
        real.push(now - START - 5000);
        now += up;
        log.batch('a', { n, s, tab: 5, rtt: 60, e: [[25, 5000, null, n]] }, IP);
      }
    };
  };

  it('amostra menor que a base vale na hora', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    const { real, send } = sender(log);
    send(1, 3000);
    send(2, 30);
    const got = await times(log, 25);
    expect(Math.abs(got[1]! - real[1]!)).toBeLessThanOrEqual(30);
  });

  it('depois de três lotes atrasados, o primeiro normal já corrige', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    const { real, send } = sender(log);
    for (let n = 1; n <= 4; n++) send(n, 30);
    for (let n = 5; n <= 7; n++) send(n, 8000);
    send(8, 30);
    const got = await times(log, 25);
    expect(Math.abs(got[7]! - real[7]!)).toBeLessThanOrEqual(30);
  });

  it('no empate, o toque fica antes do comando', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    now += 5000;
    log.command('a', 'ABCD', 'ref:vote', 1, 'ok', 1, IP);
    now += 3000;
    log.batch('a', { n: 1, s: now - 40, tab: 5, rtt: 80, e: [[22, 2945, null, 1, 5, 5, 0]] }, IP);
    const [touch] = await times(log, 22);
    const [command] = await times(log, 2);
    expect(touch).toBeLessThan(command!);
  });
});

describe('11: disco cheio', () => {
  it('salas encerradas não ficam presas na memória', async () => {
    free = 5e8;
    const log = create();
    const state = new RoomState();
    for (let i = 0; i < 200; i++) {
      log.roomCreated(`R${i}`, i, IP);
      log.join(`s${i}`, `R${i}`, 'admin', i, true, IP);
      log.state(`R${i}`, 1, state.getSnapshot());
      log.leave(`s${i}`, 'transport close', 0);
      log.roomClosed(`R${i}`);
    }
    await log.flush();
    expect((log as unknown as { dirty: Set<unknown> }).dirty.size).toBe(0);
    state.destroy();
  });
});

describe('2ª revisão: duas oscilações em 45 s contam duas', () => {
  it('as antigas que expiram depois não contam de novo', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    now += 10_000;
    log.join('b', 'ABCD', 'left', 5, true, IP);
    now += 10_000;
    log.join('c', 'ABCD', 'left', 5, true, IP);
    now += 25_000;
    log.leave('a', 'ping timeout', 45_000);
    now += 10_000;
    log.leave('b', 'ping timeout', 45_000);
    expect((await rooms(log))[0]!.drops).toBe(2);
  });
});

describe('2ª revisão: cota por IP com 40% para o servidor', () => {
  it('ginásio de dez salas atrás de um IP: as telas param antes, voto e estado seguem gravados', async () => {
    const written = new Map<number, number>();
    const channel: LogChannel = {
      async request<T>(request: LogOp): Promise<T> {
        if (request.op !== 'write') return (request.op === 'load' ? [] : null) as T;
        for (const { events } of request.writes) {
          for (const e of events) written.set(e.kind, (written.get(e.kind) ?? 0) + 1);
        }
        return request.writes.map((_, i) => ({ id: i + 1, devices: [] })) as T;
      },
      restart() {},
      async terminate() {}
    };
    const log = new RoomLog({ file: path.join(dir, 'x.db'), now: () => now, freeBytes: () => free, flushMs: 3_600_000, channel });
    logs.push(log);
    for (let r = 0; r < 10; r++) {
      for (let i = 0; i < 7; i++) log.join(`${r}:${i}`, `S${r}`, 'admin', r * 10 + i, true, IP);
    }
    await log.flush();
    const mouse = Array.from({ length: 120 }, () => [28, 0, null, 1, 2]);
    let refused = 0;
    for (let n = 1; refused < 70; n++) {
      refused = 0;
      now += 1000;
      for (let r = 0; r < 10; r++) {
        for (let i = 0; i < 7; i++) {
          const ack = log.batch(`${r}:${i}`, { n, s: now, tab: r * 10 + i, e: mouse }, IP);
          if ('error' in ack) refused += 1;
        }
        await log.flush();
      }
      await log.flush();
    }
    const screen = written.get(28)!;
    expect(screen).toBeLessThanOrEqual(ROOM_LOG_LIMITS.eventsPerIpPerDay * 0.6);
    expect(screen).toBeGreaterThan(ROOM_LOG_LIMITS.eventsPerIpPerDay * 0.55);

    for (let i = 0; i < 15_000; i++) {
      for (let r = 0; r < 10; r++) log.command(`${r}:0`, `S${r}`, 'ref:vote', 1, 'ok', i, IP);
      if (i % 100 === 99) await log.flush();
    }
    await log.flush();
    expect(written.get(2)).toBe(150_000);
  }, 60_000);
});

describe('quedas por aparelho', () => {
  const perDevice = async (log: RoomLog) => {
    const [room] = await rooms(log);
    const { devices } = (await log.detail(room!.id as number))!;
    expect(devices.reduce((sum, d) => sum + d.drops, 0)).toBe(room!.drops);
    return devices.map((d) => [d.drops, d.dropsKnown]);
  };

  it('a soma bate com a sala: duas oscilações na aba e falta de sinal na tela antiga', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    log.join('b', 'ABCD', 'left', 5, true, IP);
    await log.flush();
    log.join('c', 'ABCD', 'left', 5, true, IP);
    log.leave('a', 'ping timeout', 45_000);
    log.leave('b', 'ping timeout', 45_000);
    log.join('old', 'ABCD', 'right', null, true, IP);
    log.leave('old', 'ping timeout', 45_000);
    log.command('c', 'ABCD', 'ref:vote', 1, 'ok', 1, IP);
    expect(await perDevice(log)).toEqual([
      [2, true],
      [1, false]
    ]);
  });

  it('recarregar a página desconta no aparelho e na sala', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true, IP);
    log.leave('a', 'transport close', 0);
    log.join('b', 'ABCD', 'left', 5, true, IP);
    await log.flush();
    log.batch('b', { n: 1, s: now, tab: 5, e: [[20, 0, null, 5, 1, 390, 844]] }, IP);
    expect(await perDevice(log)).toEqual([[0, true]]);
  });
});
