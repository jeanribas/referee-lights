// Suíte de competição (matriz de permissões e fluxo de decisão) rodando de novo
// com o histórico ligado e o gravador lançando erro em toda chamada. Nada pode mudar para quem está na sala.
import { expect, it, vi } from 'vitest';

import { RoomLog } from '../src/room-log.js';

process.env.ROOM_LOG = 'on';
const boom = () => {
  throw new Error('boom');
};
const names = [
  'roomCreated', 'roomRestored', 'roomClosed', 'state', 'linksRotated', 'join', 'leave', 'refused', 'command', 'batch',
  'close', 'ready'
] as const;
const spies = Object.fromEntries(names.map((name) => [name, vi.spyOn(RoomLog.prototype, name).mockImplementation(boom)]));
await import('./socket-permissions.test.js');

it('o gravador foi chamado e lançou', () => {
  for (const name of ['roomCreated', 'state', 'join', 'leave', 'refused', 'command']) {
    expect(spies[name]).toHaveBeenCalled();
  }
});
