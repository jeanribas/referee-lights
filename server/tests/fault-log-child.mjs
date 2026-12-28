// Thread do histórico com defeito de propósito, para os testes de competição.
// `ROOM_LOG_TEST_FAULT`: slow (300 ms por gravação), full (sem espaço) ou
// watch (só anota as gravações que falharem).
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { register } from 'tsx/esm/api';

register();
const { RoomLogStore } = await import('../src/room-log-store.ts');

const fault = process.env.ROOM_LOG_TEST_FAULT;
const mark = (what) => appendFileSync(path.join(path.dirname(process.argv[2]), `fault-${what}`), '.');
const real = RoomLogStore.prototype.write;

RoomLogStore.prototype.write = function (...args) {
  if (fault === 'slow') {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    mark('slow');
  }
  if (fault === 'full') {
    mark('full');
    throw Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' });
  }
  try {
    return real.apply(this, args);
  } catch (error) {
    mark('failed');
    throw error;
  }
};

await import('../src/room-log-child.ts');
