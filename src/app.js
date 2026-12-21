import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config/env.js';
import { requireApiKey } from './middlewares/auth.js';
import { corsMiddleware } from './middlewares/cors.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { createRateLimiter } from './middlewares/rateLimit.js';
import { createAuditRouter } from './routes/audit.routes.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createInstanceRouter } from './routes/instance.routes.js';
import { createMessageRouter } from './routes/message.routes.js';
import { createWebhookRouter } from './routes/webhook.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

export function createApp(manager, startedAtIso = new Date().toISOString()) {
  const app = express();

  app.use(corsMiddleware);
  app.use(express.json({ limit: config.bodyLimit }));
  app.use(createRateLimiter(config.rateLimitPerMin));

  // Painel Web embutido (/dashboard) — autenticação feita via API_KEY nas chamadas à API
  app.get('/dashboard', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'dashboard.html'));
  });

  // Rotas públicas de saúde e contrato OpenAPI
  app.use(createHealthRouter(manager, startedAtIso));

  // Todas as rotas abaixo exigem API Key
  app.use(requireApiKey);
  app.use(createInstanceRouter(manager));
  app.use(createMessageRouter(manager));
  app.use(createWebhookRouter(manager));
  app.use(createAuditRouter(manager));

  // Tratamento padronizado de erros
  app.use(errorHandler);

  return app;
}
