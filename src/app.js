import express from 'express';
import { config } from './config/env.js';
import { requireApiKey } from './middlewares/auth.js';
import { corsMiddleware } from './middlewares/cors.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createInstanceRouter } from './routes/instance.routes.js';
import { createMessageRouter } from './routes/message.routes.js';

export function createApp(manager, startedAtIso = new Date().toISOString()) {
  const app = express();

  app.use(corsMiddleware);
  app.use(express.json({ limit: config.bodyLimit }));

  // Rotas públicas de saúde
  app.use(createHealthRouter(manager, startedAtIso));

  // Todas as rotas abaixo exigem API Key
  app.use(requireApiKey);
  app.use(createInstanceRouter(manager));
  app.use(createMessageRouter(manager));

  // Tratamento padronizado de erros
  app.use(errorHandler);

  return app;
}
