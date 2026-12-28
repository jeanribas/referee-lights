import { config } from './config.js';
import { initGeo } from './geo.js';
import { createServer } from './server.js';

/** Prazo para gravar o que falta do histórico antes de sair. */
const SHUTDOWN_MS = 800;

/**
 * Publicação manda SIGTERM. Grava o que falta e sai, sem fechar as conexões das
 * telas de forma organizada: elas tratam "desconectado pelo servidor" de outro
 * jeito e poderiam não reconectar.
 */
function saveHistoryOnSignal(app: Awaited<ReturnType<typeof createServer>>) {
  const { roomLog } = app;
  if (!roomLog) return;
  const stop = () => {
    const exit = () => process.exit(0);
    setTimeout(exit, SHUTDOWN_MS);
    void roomLog.close(SHUTDOWN_MS).finally(exit);
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

async function main() {
  const app = await createServer();
  saveHistoryOnSignal(app);
  // Não bloqueia o boot: o servidor sobe e o geo entra quando o .mmdb carregar
  void initGeo();
  try {
    await app.listen({ port: config.PORT, host: '0.0.0.0' });
    app.log.info(`Server listening on port ${config.PORT}`);
  } catch (error) {
    app.log.error({ err: error }, 'failed_to_start');
    process.exit(1);
  }
}

main();
