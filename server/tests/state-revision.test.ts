// Número da mudança (`revision`): sobe quando o estado muda, nunca pela passagem do tempo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RoomState } from '../src/state.js';

let state: RoomState;

beforeEach(() => {
  vi.useFakeTimers();
  state = new RoomState();
});

afterEach(() => {
  state.destroy();
  vi.useRealTimers();
});

describe('revision', () => {
  it('começa em zero e sobe no voto e no cartão', () => {
    expect(state.revision).toBe(0);
    state.setVote('left', 'white');
    expect(state.revision).toBe(1);
    state.setCard('center', 2);
    expect(state.revision).toBe(2);
  });

  it('não entra no snapshot', () => {
    expect(state.getSnapshot()).not.toHaveProperty('rev');
  });

  it('repetir o mesmo comando sem efeito não sobe', () => {
    state.setVote('left', 'white');
    const rev = state.revision;
    state.setVote('left', 'white');
    state.resetTimer();
    state.setConnected('left', false);
    state.setIntervalVisible(false);
    expect(state.revision).toBe(rev);
  });

  it('cinco ticks do cronômetro e do intervalo não sobem', () => {
    state.startTimer();
    state.configureInterval(600);
    state.startInterval();
    const rev = state.revision;
    let ticks = 0;
    state.onSnapshot(() => (ticks += 1));
    vi.advanceTimersByTime(1000);
    expect(ticks).toBeGreaterThanOrEqual(5);
    expect(state.revision).toBe(rev);
    state.setConnected('left', false); // sem mudança, mesmo depois do tempo passar
    expect(state.revision).toBe(rev);
  });

  it('chegar a zero sobe uma vez (cronômetro e intervalo)', () => {
    state.startTimerWithSeconds(1);
    let rev = state.revision;
    vi.advanceTimersByTime(2000);
    expect(state.getSnapshot().running).toBe(false);
    expect(state.revision).toBe(rev + 1);

    state.configureInterval(1);
    state.startInterval();
    rev = state.revision;
    vi.advanceTimersByTime(2000);
    expect(state.getSnapshot().intervalRunning).toBe(false);
    expect(state.revision).toBe(rev + 1);
  });

  it('voto depois de revelado não sobe', () => {
    state.setVote('left', 'white');
    state.setVote('center', 'white');
    state.setVote('right', 'white');
    expect(state.getSnapshot().phase).toBe('revealed');
    const rev = state.revision;
    state.setVote('left', 'red');
    state.setCard('left', 1);
    expect(state.revision).toBe(rev);
  });

  it('acertar o cronômetro já rodando sobe', () => {
    state.startTimer();
    const rev = state.revision;
    state.startTimerWithSeconds(90);
    expect(state.revision).toBe(rev + 1);
    state.startTimer();
    expect(state.revision).toBe(rev + 1);
  });
});
