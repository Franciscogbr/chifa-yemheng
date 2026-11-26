import { createApp } from './app.js';
import { env } from './config/env.js';
import { initSentry } from './config/sentry.js';
import { desactivarCombosVencidosService } from './services/combos-service.js';

process.on('unhandledRejection', (reason) => {
  // eslint-disable-next-line no-console
  console.error('[unhandledRejection]', reason);
});

initSentry();

const app = createApp();

app.listen(env.PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Chifa Yemheng API escuchando en http://localhost:${env.PORT}/api/v1`);
});

const sincronizarCombosVencidos = async () => {
  try {
    await desactivarCombosVencidosService();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[Combos] No se pudieron desactivar combos vencidos:', error);
  }
};

void sincronizarCombosVencidos();
const temporizadorCombos = setInterval(() => {
  void sincronizarCombosVencidos();
}, 60_000);
temporizadorCombos.unref();
