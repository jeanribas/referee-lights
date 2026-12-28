// Processo do histórico: o único que encosta no `room-log.db`. Separado do
// servidor porque uma falha nativa do SQLite, ou matá-lo preso, não pode
// alcançar o voto.
import { createLogHandler, type LogOp } from './room-log-ops.js';

const handle = createLogHandler(process.argv[2]!);

// Ctrl+C e desligamento chegam ao grupo todo; quem decide a saída é o canal
process.on('SIGINT', () => {});
process.on('SIGTERM', () => {});

process.on('message', async (message) => {
  const { id, request } = message as { id: number; request: LogOp };
  let reply;
  try {
    reply = { id, result: await handle(request) };
  } catch (error) {
    const { code, message: text } = error as { code?: string; message?: string };
    reply = { id, error: { code, message: text } };
  }
  if (process.connected) process.send!(reply, undefined, undefined, () => {});
});

// Servidor saiu, por qualquer motivo: o que já chegou está gravado; sai
process.on('disconnect', () => {
  void handle({ op: 'close' }).finally(() => process.exit(0));
});
