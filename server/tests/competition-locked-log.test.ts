// Suíte de competição (matriz de permissões e fluxo de decisão) rodando de novo
// com o histórico ligado e o banco travado por outro processo. Nada pode mudar para quem está na sala.
import { existsSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { RoomLog } from '../src/room-log.js';

process.env.ROOM_LOG = 'on';
RoomLog.defaults.childEnv = { ROOM_LOG_TEST_FAULT: 'watch' };
RoomLog.defaults.flushMs = 20;
RoomLog.defaults.childUrl = new URL('./fault-log-child.mjs', import.meta.url);
await import('./socket-permissions.test.js');

let lock: Database.Database;
// Roda depois do beforeAll da suíte: o servidor já abriu o arquivo
beforeAll(() => {
  lock = new Database(path.join(path.dirname(process.env.ANALYTICS_DB_PATH!), 'room-log.db'));
  lock.exec('BEGIN EXCLUSIVE');
});
afterAll(() => {
  lock.exec('ROLLBACK');
  lock.close();
});

it('as gravações falharam de fato', async () => {
  // A thread espera o outro escritor 1 s antes de desistir
  await expect
    .poll(() => existsSync(path.join(path.dirname(process.env.ANALYTICS_DB_PATH!), 'fault-failed')), { timeout: 4000 })
    .toBe(true);
});
