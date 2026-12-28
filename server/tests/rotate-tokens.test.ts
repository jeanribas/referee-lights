// Troca de links no meio da tentativa: sem decisão, votos e cartões caem; com
// a decisão na tela, as luzes ficam até a limpeza normal. O Key Relay só
// dispara por decisão dos votos válidos, uma vez.
import { spawn } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KeyRelay } from '../src/key-relay.js';
import { RoomManager } from '../src/rooms.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn(() => ({ once: vi.fn() })) }));

const sent = () => vi.mocked(spawn).mock.calls.map((call) => JSON.stringify(call[1]));

function setup() {
  const relay = new KeyRelay();
  const manager = new RoomManager((roomId, snapshot) => relay.onStateUpdate(roomId, snapshot));
  const { roomId } = manager.createRoom();
  relay.start(roomId, 'a', 'b');
  return { manager, roomId, state: manager.getRoomState(roomId)! };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(spawn).mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('troca de links no meio da tentativa', () => {
  it('sem decisão: limpa votos e cartões e não mexe no cronômetro', () => {
    const { manager, roomId, state } = setup();
    state.startTimer();
    vi.advanceTimersByTime(5_000);
    state.setVote('left', 'white');
    state.setCard('center', 2);
    const before = state.getSnapshot();

    manager.rotateRefereeTokens(roomId);

    const after = state.getSnapshot();
    expect(after.phase).toBe('idle');
    expect(after.votes).toEqual({ left: null, center: null, right: null });
    expect(after.cards).toEqual({ left: [], center: [], right: [] });
    expect(after.running).toBe(true);
    expect(after.timerMs).toBe(before.timerMs);
    state.stopTimer();
  });

  it('votos de antes não decidem junto com os novos nem disparam a tecla', () => {
    const { manager, roomId, state } = setup();
    state.setVote('left', 'white');
    state.setVote('center', 'white');
    manager.rotateRefereeTokens(roomId);
    manager.rotateRefereeTokens(roomId);

    state.setVote('right', 'red');
    expect(state.getSnapshot().phase).toBe('idle');
    state.setVote('left', 'red');
    state.setVote('center', 'white');
    expect(state.getSnapshot().phase).toBe('revealed');
    vi.advanceTimersByTime(2_000);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toContain('b');
    expect(sent()[0]).not.toContain('keystroke \\"a');
  });

  it.each([0, 3_000])('com decisão na tela (tecla %d ms depois): luzes ficam 10 s e a tecla sai uma vez', (wait) => {
    const { manager, roomId, state } = setup();
    state.setVote('left', 'white');
    state.setVote('center', 'white');
    state.setVote('right', 'red');
    vi.advanceTimersByTime(wait);

    manager.rotateRefereeTokens(roomId);
    manager.rotateRefereeTokens(roomId);

    expect(state.getSnapshot().phase).toBe('revealed');
    expect(state.getSnapshot().votes).toEqual({ left: 'white', center: 'white', right: 'red' });
    vi.advanceTimersByTime(9_999 - wait);
    expect(state.getSnapshot().phase).toBe('revealed');
    vi.advanceTimersByTime(1);
    expect(state.getSnapshot().phase).toBe('idle');
    expect(sent()).toHaveLength(1);
  });
});
