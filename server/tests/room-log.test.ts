// Gravador com relógio falso: relógio dos aparelhos, fila, limites e falhas.
import { existsSync, mkdirSync, mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RoomLog, ROOM_LOG_LIMITS, type RoomLogOptions } from '../src/room-log.js';
import { createLogHandler, type LogOp } from '../src/room-log-ops.js';
import { RoomLogStore } from '../src/room-log-store.js';
import type { LogChannel } from '../src/room-log-process.js';
import { RoomState } from '../src/state.js';

const START = Date.UTC(2026, 11, 25, 12);
let dir: string;
let file: string;
let now = START;
let free = 50 * 1024 ** 3;
let warnings: string[] = [];
let writeHook: (() => void) | null = null;
const logs: RoomLog[] = [];

/** O mesmo código da thread, no próprio processo, com um ponto para injetar falha na gravação. */
function inline(target: string): LogChannel {
  const handle = createLogHandler(target);
  return {
    async request<T>(request: LogOp): Promise<T> {
      if (request.op === 'write') writeHook?.();
      return (await handle(structuredClone(request))) as T;
    },
    restart() {},
    async terminate() {}
  };
}

function create(options: Partial<RoomLogOptions> = {}): RoomLog {
  const log = new RoomLog({
    file,
    now: () => now,
    freeBytes: () => free,
    warn: (m) => warnings.push(m),
    flushMs: 3_600_000,
    channel: inline(file),
    ...options
  });
  logs.push(log);
  return log;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'rl-recorder-'));
  file = path.join(dir, 'room-log.db');
  now = START;
  free = 50 * 1024 ** 3;
  warnings = [];
  writeHook = null;
});

afterEach(async () => {
  writeHook = null;
  vi.restoreAllMocks();
  while (logs.length) await logs.pop()?.close();
  rmSync(dir, { recursive: true, force: true });
});

type Row = { seq: number; t: number; dev: number; kind: number; rev: number | null; a: number | null; b: number | null; c: number | null; d: number | null };

async function rows(log: RoomLog, id = 1): Promise<Row[]> {
  await log.flush();
  return ((await log.page(id, 0, 100_000))?.events ?? []).map(([seq, t, dev, kind, rev, a, b, c, d]) => ({ seq, t, dev, kind, rev, a, b, c, d }));
}
const room = async (log: RoomLog, id = 1) => {
  await log.flush();
  return (await log.detail(id))!;
};

/** Lote de uma tela cujo relógio está `skew` ms adiantado e cuja subida leva `up` ms. */
function send(log: RoomLog, socket: string, n: number, events: unknown[], { skew = 0, up = 0, rtt = null as number | null, tab = 9 } = {}) {
  const s = now + skew;
  now += up;
  return log.batch(socket, { n, s, tab, ...(rtt === null ? {} : { rtt }), e: events }, '203.0.113.9');
}

function joined(options?: Partial<RoomLogOptions>) {
  const log = create(options);
  log.roomCreated('ABCD', 7);
  log.join('sock', 'ABCD', 'admin', null, true);
  return log;
}

describe('relógio', () => {
  it('aparelho 3 h adiantado: os eventos caem na hora do servidor', async () => {
    const log = joined();
    now = START + 60_000;
    send(log, 'sock', 1, [[25, 500, null, 1]], { skew: 3 * 3600_000, up: 40, rtt: 80 });
    const event = (await rows(log)).find((r) => r.kind === 25)!;
    // real: START + 59 500; erro máximo: metade da ida e volta
    expect(Math.abs(event.t - 59_500)).toBeLessThanOrEqual(40);
  });

  it('rede assimétrica: o erro fica dentro de metade da ida e volta', async () => {
    const log = joined();
    now = START + 10_000;
    send(log, 'sock', 1, [[25, 0, null, 1]], { skew: -5000, up: 190, rtt: 200 });
    expect(Math.abs((await rows(log)).at(-1)!.t - 10_000)).toBeLessThanOrEqual(100);
  });

  it('um lote atrasado não muda a base; três seguidos discordando mudam', async () => {
    const log = joined();
    now = START + 10_000;
    send(log, 'sock', 1, [[25, 0, null, 1]]);
    // relógio do aparelho volta 1 h
    const skew = -3600_000;
    const real: number[] = [];
    for (let n = 2; n <= 4; n++) {
      now += 5000;
      real.push(now - START);
      send(log, 'sock', n, [[25, 0, null, n]], { skew });
    }
    const times = (await rows(log)).filter((r) => r.kind === 25).map((r) => r.t);
    expect(times[1]).toBeLessThan(real[0]! - 800_000); // ainda na base antiga (piso: 15 min)
    expect(times[3]).toBe(real[2]); // base trocada
  });

  it('a tela nunca mostra antes do envio e o toque nunca passa do comando', async () => {
    const log = joined();
    const state = new RoomState();
    state.setVote('left', 'white');
    now = START + 5000;
    log.state('ABCD', 1, state.getSnapshot());
    now = START + 5030;
    log.command('sock', 'ABCD', 'admin:ready', null, 'ok', 2, '203.0.113.9');
    now = START + 9000;
    // estimativas erradas de propósito: mostrou antes do envio, tocou logo depois do comando
    send(log, 'sock', 1, [[21, 4100, 1, 12], [22, 3830, null, 4, 500, 500, 0]], { rtt: 200 });
    const all = await rows(log);
    expect(all.find((r) => r.kind === 21)!.t).toBe(5000);
    expect(all.find((r) => r.kind === 22)!.t).toBe(5029);
    state.destroy();
  });
});

describe('lotes', () => {
  it('lote repetido é ignorado pelo número', async () => {
    const log = joined();
    expect(send(log, 'sock', 1, [[25, 0, null, 1]])).toEqual({ ok: true });
    expect(send(log, 'sock', 1, [[25, 0, null, 1]])).toEqual({ ok: true });
    expect((await rows(log)).filter((r) => r.kind === 25)).toHaveLength(1);
  });

  it('sem registro nada é aceito', async () => {
    const log = joined();
    expect(send(log, 'outro', 1, [[25, 0, null, 1]])).toEqual({ error: 'not_authorised' });
    log.leave('sock', 'client namespace disconnect', 0);
    expect(send(log, 'sock', 1, [[25, 0, null, 1]])).toEqual({ error: 'not_authorised' });
    expect((await rows(log)).filter((r) => r.kind === 25)).toHaveLength(0);
  });

  it('1 lote por segundo com rajada de 5', async () => {
    const log = joined();
    const acks = Array.from({ length: 7 }, (_, i) => send(log, 'sock', i + 1, [[25, 0, null, 1]]));
    expect(acks.filter((a) => 'ok' in a)).toHaveLength(5);
    expect(acks.at(-1)).toEqual({ error: 'rate_limited' });
    now += 1000;
    expect(send(log, 'sock', 20, [[25, 0, null, 1]])).toEqual({ ok: true });
  });

  it('lote inválido não grava nada e o seguinte vale', async () => {
    const log = joined();
    expect(send(log, 'sock', 1, [[25, 0, null, 1], [99, 0]])).toEqual({ error: 'invalid_payload' });
    expect(send(log, 'sock', 1, [[25, 0, null, 1]])).toEqual({ ok: true });
    expect((await rows(log)).filter((r) => r.kind === 25)).toHaveLength(1);
  });

  it('a tela aberta descreve o aparelho e marca a primeira vez', async () => {
    const log = joined();
    send(log, 'sock', 1, [[20, 0, null, 1, 0, 1280, 720]], { rtt: 60 });
    const detail = await room(log);
    expect(detail.room).toMatchObject({ code: 'ABCD', sessionId: 7, firstUse: 1, screens: 1, live: true });
    expect(detail.devices).toEqual([
      { dev: 1, role: 1, screen: 1, tab: 9, uses: 0, w: 1280, h: 720, os: null, osMajor: null, rttMs: 60, drops: 0, dropsKnown: true }
    ]);
  });
});

describe('aparelhos e quedas', () => {
  it('a mesma aba volta no mesmo aparelho e conta queda; fechar no fim não conta', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true);
    log.leave('a', 'transport close', 10);
    expect((await room(log)).room.drops).toBe(0);
    log.join('b', 'ABCD', 'left', 5, true);
    expect((await room(log)).room).toMatchObject({ drops: 1, screens: 1 });
  });

  it('página recarregada não é queda', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 5, true);
    log.leave('a', 'transport close', 10);
    log.join('b', 'ABCD', 'left', 5, true);
    send(log, 'b', 1, [[20, 0, null, 5, 1, 390, 844]], { tab: 5 });
    expect((await room(log)).room.drops).toBe(0);
  });

  it('sumir sem sinal com a sala em uso é queda', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', null, true);
    log.join('adm', 'ABCD', 'admin', null, true);
    log.leave('a', 'ping timeout', 45_000);
    log.command('adm', 'ABCD', 'admin:ready', null, 'ok', 1, '203.0.113.9');
    expect((await room(log)).room.drops).toBe(1);
  });

  it('a aba que só chega no lote junta com o aparelho conhecido', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', null, true);
    send(log, 'a', 1, [[25, 0, null, 1]], { tab: 33 });
    log.leave('a', 'transport close', 0);
    log.join('b', 'ABCD', 'left', null, true);
    send(log, 'b', 2, [[25, 0, null, 0]], { tab: 33 });
    expect((await rows(log)).filter((r) => r.kind === 25).map((r) => r.dev)).toEqual([1, 1]);
  });

  it('40 aparelhos por sala: o 41º não grava lotes', async () => {
    const log = create();
    for (let i = 1; i <= ROOM_LOG_LIMITS.devicesPerRoom + 1; i++) log.join(`s${i}`, 'ABCD', 'left', i, true);
    expect(send(log, 's41', 1, [[25, 0, null, 1]], { tab: 41 })).toEqual({ error: 'limit' });
    expect((await room(log)).room).toMatchObject({ screens: 40, truncated: 1 });
  });
});

describe('limites', () => {
  const full = Array.from({ length: 120 }, () => [25, 0, null, 1]);
  const drain = async (log: RoomLog, socket: string, tab: number, batches: number) => {
    let last: unknown;
    for (let i = 1; i <= batches; i++) {
      now += 1000;
      last = send(log, socket, i, full, { tab });
      if (i % 10 === 0) await log.flush();
    }
    await log.flush();
    return last;
  };

  it('40 mil eventos por aparelho e 80 mil das telas por sala', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 1, true);
    expect(await drain(log, 'a', 1, 334)).toEqual({ error: 'limit' });
    log.join('b', 'ABCD', 'center', 2, true);
    expect(await drain(log, 'b', 2, 333)).toEqual({ ok: true });
    log.join('c', 'ABCD', 'right', 3, true);
    expect(await drain(log, 'c', 3, 1)).toEqual({ error: 'limit' });
    expect((await room(log)).room.truncated).toBe(1);
  }, 30_000);

  it('40 mil eventos do servidor por sala', async () => {
    const log = create();
    log.join('a', 'ABCD', 'admin', 1, true);
    for (let i = 0; i < ROOM_LOG_LIMITS.serverEventsPerRoom + 10; i++) {
      log.command('a', 'ABCD', 'admin:ready', null, 'ok', null, '203.0.113.9');
      if (i % 1000 === 0) await log.flush();
    }
    await log.flush();
    expect((await room(log)).room).toMatchObject({ events: ROOM_LOG_LIMITS.serverEventsPerRoom, truncated: 1 });
  }, 30_000);

  it('200 recusas por sala', async () => {
    const log = create();
    for (let i = 0; i < 300; i++) log.refused('ABCD', 'admin', 'pin', `198.51.100.${i % 200}`);
    expect(await rows(log)).toHaveLength(ROOM_LOG_LIMITS.refusalsPerRoom);
  });

  it('500 mil eventos por IP por dia', async () => {
    const log = create();
    const use = (log as unknown as { ipUse: Map<string, { day: number; count: number }> }).ipUse;
    log.join('a', 'ABCD', 'left', 1, true);
    use.set('203.0.113.9', { day: Math.floor(now / 86_400_000), count: ROOM_LOG_LIMITS.eventsPerIpPerDay });
    expect(send(log, 'a', 1, [[25, 0, null, 1]], { tab: 1 })).toEqual({ error: 'limit' });
    now += 86_400_000;
    expect(send(log, 'a', 2, [[25, 0, null, 1]], { tab: 1 })).toEqual({ ok: true });
  });

  it('fila cheia descarta primeiro mouse e rolagem e registra quantos', async () => {
    const log = create();
    log.join('a', 'ABCD', 'admin', 1, true);
    await log.flush();
    const mouse = Array.from({ length: 100 }, () => [28, 0, null, 1, 2]);
    for (let i = 1; i <= 50; i++) {
      now += 1000;
      send(log, 'a', i, mouse, { tab: 1 });
    }
    now += 1000;
    expect(send(log, 'a', 51, [[25, 0, null, 1]], { tab: 1 })).toEqual({ ok: true });
    const all = await rows(log);
    expect(all.some((r) => r.kind === 25)).toBe(true);
    await log.flush();
    expect((await rows(log)).find((r) => r.kind === 8)?.a).toBeGreaterThan(0);
  });

  it('seis horas sem evento abrem um registro novo', async () => {
    const log = create();
    log.linksRotated('ABCD');
    await log.flush();
    now += ROOM_LOG_LIMITS.idleMs + 1;
    log.linksRotated('ABCD');
    await log.flush();
    expect((await log.list({ limit: 10 })).rooms).toHaveLength(2);
  });

  it('com menos de 1 GB livre para de gravar e volta depois', async () => {
    const log = create();
    log.join('a', 'ABCD', 'left', 1, true);
    await log.flush();
    free = 500 * 1024 ** 2;
    await log.maintain();
    expect(send(log, 'a', 1, [[25, 0, null, 1]], { tab: 1 })).toEqual({ error: 'unavailable' });
    log.linksRotated('ABCD');
    free = 50 * 1024 ** 3;
    await log.maintain();
    await log.flush();
    expect((await rows(log)).map((r) => r.kind)).toEqual([3, 11, 3, 8]);
  });
});

describe('falhas', () => {
  const pauseLine = /pausado por 10 min/;

  it('cinco erros seguidos pausam, com uma linha de log, e nada lança', async () => {
    const log = joined();
    let calls = 0;
    writeHook = () => {
      calls += 1;
      throw Object.assign(new Error('boom'), { code: 'SQLITE_FULL' });
    };
    for (let i = 0; i < 8; i++) await log.flush();
    expect(calls).toBe(5);
    expect(warnings.filter((w) => pauseLine.test(w))).toHaveLength(1);
    expect(send(log, 'sock', 1, [[25, 0, null, 1]])).toEqual({ error: 'unavailable' });
    writeHook = null;
    now += ROOM_LOG_LIMITS.pauseMs + 1;
    await log.flush();
    expect((await rows(log)).map((r) => r.kind)).toContain(3);
  });

  it('corrompido em uso: recria e segue gravando', async () => {
    const log = joined();
    await log.flush();
    vi.spyOn(RoomLogStore.prototype, 'write').mockImplementationOnce(() => {
      throw Object.assign(new Error('malformado'), { code: 'SQLITE_CORRUPT' });
    });
    log.linksRotated('ABCD');
    await log.flush();
    await log.flush();
    expect((await log.list({ limit: 5 })).rooms).toHaveLength(1);
    expect(existsSync(`${file}.corrupt`)).toBe(true);
  });

  it('banco que não abre não lança e é tentado de novo', async () => {
    mkdirSync(file);
    const log = create();
    log.join('a', 'ABCD', 'left', 1, true);
    await log.flush();
    await expect(log.list({ limit: 1 })).rejects.toThrow();
    rmdirSync(file);
    await log.flush();
    expect((await log.list({ limit: 1 })).rooms).toHaveLength(1);
  });

  it('sala sem nenhum evento não fica presa na lista de pendentes', async () => {
    const log = create();
    log.setRecording(false);
    log.join('a', 'ABCD', 'left', 1, true);
    await log.flush();
    expect((log as unknown as { dirty: Set<unknown> }).dirty.size).toBe(0);
  });

  it('pausado pelo painel não grava; ligado de novo volta', async () => {
    const log = joined();
    log.setRecording(false);
    expect(send(log, 'sock', 1, [[25, 0, null, 1]])).toEqual({ error: 'recording_off' });
    log.linksRotated('ABCD');
    log.setRecording(true);
    log.linksRotated('ABCD');
    expect((await rows(log)).map((r) => r.kind)).toEqual([3, 10, 11, 3, 6]);
  });
});

describe('reinício do processo', () => {
  it('continua o mesmo registro e a mesma sequência', async () => {
    const first = joined();
    await first.close();
    const second = create();
    await second.ready();
    now += 5000;
    second.roomRestored('ABCD');
    second.join('z', 'ABCD', 'admin', null, true);
    const all = await rows(second);
    expect(all.map((r) => [r.seq, r.kind])).toEqual([[1, 3], [2, 7], [3, 3]]);
    expect((await room(second)).room.screens).toBe(1);
  });

  it('sala encerrada leva o marco e não reabre', async () => {
    const log = joined();
    log.roomClosed('ABCD');
    await log.flush();
    expect((await room(log)).room.endedMs).toBe(START);
    expect((await rows(log)).at(-1)!.kind).toBe(9);
    await log.close();
    const second = create();
    await second.ready();
    second.roomRestored('ABCD');
    await second.flush();
    expect((await second.page(1, 0, 10))!.events).toHaveLength(2);
  });

  it('sala criada e nunca usada não vira registro', async () => {
    const log = create();
    log.roomCreated('ABCD', 1);
    log.roomClosed('ABCD');
    await log.flush();
    expect((await log.list({ limit: 1 })).rooms).toEqual([]);
  });
});

describe('motivo da pausa', () => {
  const status = async (log: RoomLog) => {
    const { recording, reason } = await log.list({ limit: 1 });
    return { recording, reason };
  };

  it('gravando, pausado à mão e pausado por falha', async () => {
    const log = joined();
    expect(await status(log)).toEqual({ recording: true, reason: null });
    log.setRecording(false);
    expect(await status(log)).toEqual({ recording: false, reason: 'manual' });
    log.setRecording(true);
    writeHook = () => {
      throw Object.assign(new Error('preso'), { code: 'CHILD_TIMEOUT' });
    };
    log.linksRotated('ABCD');
    for (let i = 0; i < ROOM_LOG_LIMITS.failedWrites; i++) await log.flush();
    expect(await status(log)).toEqual({ recording: false, reason: 'failure' });
    // passada a pausa, só volta a dizer que grava depois de gravar de fato
    now += ROOM_LOG_LIMITS.pauseMs + 1;
    expect(await status(log)).toEqual({ recording: false, reason: 'failure' });
    writeHook = null;
    await log.flush();
    expect(await status(log)).toEqual({ recording: true, reason: null });
  });

  it('gravador preso: uma linha de log a cada 10 min enquanto durar', async () => {
    const log = joined();
    writeHook = () => {
      throw Object.assign(new Error('desistiu'), { code: 'CHILD_OFF' });
    };
    for (let minute = 0; minute < 30; minute++) {
      await log.flush();
      await log.maintain();
      now += 60_000;
    }
    expect(warnings.filter((w) => /histórico da sala/.test(w))).toHaveLength(3);
  });
});

describe('motivo da pausa', () => {
  it('a manutenção que volta a dar certo, sem nada para gravar, encerra a falha', async () => {
    const real = inline(file);
    let broken = false;
    const log = create({
      channel: {
        ...real,
        request: <T>(request: LogOp) => {
          if (broken && request.op === 'purge') return Promise.reject(new Error('disco'));
          return real.request<T>(request);
        }
      }
    });
    await log.ready();
    await log.maintain();
    broken = true;
    for (let i = 0; i < ROOM_LOG_LIMITS.failedWrites; i++) await log.maintain();
    expect(log.reason).toBe('failure');

    broken = false;
    now += ROOM_LOG_LIMITS.pauseMs + 1;
    warnings = [];
    await log.maintain();
    expect(log.reason).toBeNull();
    expect(warnings).toEqual([]);
  });
});

describe('hora da tela no registro', () => {
  it('serve de referência quando o primeiro lote chega atrasado', async () => {
    const log = create();
    await log.ready();
    const skew = -3 * 3_600_000;
    log.join('s1', 'ABCD', 'left', 7, true, '', now + skew);
    const opened = now;
    now += 60_000;
    // lote que ficou 20 s preso na rede: a hora de envio é a de 20 s atrás
    log.batch('s1', { n: 1, s: now + skew - 20_000, tab: 7, e: [[22, 10_000, null, 40, 500, 500, 0]] }, '');
    const touch = (await rows(log)).find((row) => row.kind === 22)!;
    const startedMs = (await room(log)).room.startedMs;
    expect(startedMs + touch.t).toBe(opened + 30_000);
  });
});

describe('"abriu" refeito', () => {
  it.each([
    [null, 0],
    [1, 1]
  ])('com marca %s a queda contada fica em %i', async (mark, drops) => {
    const log = create();
    await log.ready();
    log.join('a', 'ABCD', 'center', 7, true);
    log.leave('a', 'transport close', 0);
    log.join('b', 'ABCD', 'center', 7, true);
    now += 1000;
    send(log, 'b', 1, [[20, 0, mark, 5, 1, 390, 844]], { tab: 7 });
    expect((await room(log)).room.drops).toBe(drops);
  });
});
