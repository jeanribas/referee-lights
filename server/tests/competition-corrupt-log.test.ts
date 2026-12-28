// Suíte de competição (matriz de permissões e fluxo de decisão) rodando de novo
// com o histórico ligado e o arquivo corrompido. Nada pode mudar para quem está na sala.
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

process.env.ROOM_LOG = 'on';
await import('./socket-permissions.test.js');

// Ainda não há servidor: o arquivo já nasce estragado para ele
const file = path.join(path.dirname(process.env.ANALYTICS_DB_PATH!), 'room-log.db');
writeFileSync(file, 'lixo '.repeat(2000));

it('o arquivo estragado foi posto de lado', () => {
  expect(existsSync(`${file}.corrupt`)).toBe(true);
});
