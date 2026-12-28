// O que o processo do histórico sabe fazer. Separado dele para os testes poderem
// rodar o mesmo código no próprio processo.
import fs from 'node:fs';
import path from 'node:path';

import { isCorruption, RoomLogStore, type ListFilter, type LogWrite, type WriteToken } from './room-log-store.js';

export type LogOp =
  | { op: 'load'; sinceMs: number }
  | { op: 'write'; token: WriteToken; writes: LogWrite[] }
  | { op: 'purge'; beforeMs: number | null; limitBytes: number }
  | { op: 'disk' }
  | { op: 'list'; filter: ListFilter }
  | { op: 'detail'; id: number }
  | { op: 'page'; id: number; after: number; limit: number }
  | { op: 'close' };

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

export function createLogHandler(file: string) {
  let store: RoomLogStore | null = null;
  let closed = false;
  const open = () => (store ??= new RoomLogStore(file));

  function run(request: Exclude<LogOp, { op: 'purge' | 'close' | 'disk' }>) {
    const db = open();
    switch (request.op) {
      case 'load':
        return db.loadOpen(request.sinceMs);
      case 'write':
        return db.write(request.writes, request.token);
      case 'list':
        return { rooms: db.list(request.filter), since: db.oldestStartedMs() };
      case 'detail': {
        const room = db.get(request.id);
        return room ? { room, devices: db.devices(request.id) } : null;
      }
      case 'page':
        return db.get(request.id) ? db.events(request.id, request.after, request.limit) : null;
    }
  }

  /** Em fatias, devolvendo a vez entre elas para as gravações continuarem. */
  async function purge(beforeMs: number | null, limitBytes: number): Promise<void> {
    if (beforeMs !== null) open().dropStale(beforeMs);
    while (!closed && open().purgeStep(beforeMs, limitBytes).more) await nextTurn();
    while (!closed && open().vacuumStep()) await nextTurn();
  }

  return async function handle(request: LogOp): Promise<unknown> {
    try {
      if (request.op === 'disk') {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const stats = fs.statfsSync(path.dirname(file));
        return stats.bavail * stats.bsize;
      }
      if (request.op === 'purge') return await purge(request.beforeMs, request.limitBytes);
      if (request.op === 'close') {
        closed = true;
        store?.close();
        store = null;
        return null;
      }
      return run(request);
    } catch (error) {
      // Corrupção descoberta em uso: guarda o arquivo e começa outro
      if (isCorruption(error) && store) {
        try {
          store.recreate();
        } catch {
          store = null;
        }
      }
      throw error;
    }
  };
}
