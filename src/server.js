import { createApp } from './app.js';
import { config } from './config/env.js';
import { InstanceManager } from './core/instanceManager.js';

// Silencia ruído interno do libsignal ao receber mensagens antigas/grupos (gateway focado em envio)
const originalConsoleError = console.error.bind(console);
console.error = (...args) => {
  const first = typeof args[0] === 'string' ? args[0] : '';
  if (
    first.includes('Bad MAC') ||
    first.includes('Failed to decrypt message with any known session') ||
    first.includes('Session error:Error: Bad MAC')
  ) {
    return;
  }
  originalConsoleError(...args);
};

const STARTED_AT = new Date().toISOString();
const manager = new InstanceManager();
const app = createApp(manager, STARTED_AT);

function startKeepAlive() {
  if (!config.keepAliveUrl) return;
  const ping = async () => {
    try {
      const res = await fetch(config.keepAliveUrl, { method: 'GET' });
      console.log(`[KeepAlive] Ping (${res.status}) em ${new Date().toLocaleTimeString('pt-BR')}`);
    } catch (err) {
      console.warn('[KeepAlive] Falha no ping:', err?.message || err);
    }
  };
  setTimeout(ping, 10 * 1000);
  setInterval(ping, 10 * 60 * 1000);
}

const server = app.listen(config.port, () => {
  console.log(
    `[Whatzapp-gateway] Online na porta ${config.port} (Baileys v7 modular | brand=${config.appBrandName})`
  );
  if (!config.apiKey) {
    console.warn('[AVISO] Defina API_KEY no arquivo .env antes de receber chamadas!');
  }
  void manager.restoreSavedSessions();
  startKeepAlive();
});

process.on('SIGINT', () => {
  console.log('[Whatzapp-gateway] Encerrando servidor...');
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  console.log('[Whatzapp-gateway] Encerrando servidor...');
  server.close(() => process.exit(0));
});
