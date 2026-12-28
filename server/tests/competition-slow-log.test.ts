// Suíte de competição (matriz de permissões e fluxo de decisão) rodando de novo
// com o histórico ligado e a thread gravando devagar (300 ms por gravação). Nada pode mudar para quem está na sala.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

import { RoomLog } from '../src/room-log.js';

process.env.ROOM_LOG = 'on';
RoomLog.defaults.childEnv = { ROOM_LOG_TEST_FAULT: 'slow' };
RoomLog.defaults.flushMs = 20;
RoomLog.defaults.childUrl = new URL('./fault-log-child.mjs', import.meta.url);
await import('./socket-permissions.test.js');

it('a gravação lenta aconteceu', () => {
  expect(existsSync(path.join(path.dirname(process.env.ANALYTICS_DB_PATH!), 'fault-slow'))).toBe(true);
});
