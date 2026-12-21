import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function resolveSessionsDir(raw) {
  if (!raw) return path.join(ROOT_DIR, 'sessions');
  return path.isAbsolute(raw) ? raw : path.resolve(ROOT_DIR, raw);
}

export const config = {
  port: Number(process.env.PORT || 8080),
  apiKey: (process.env.API_KEY || process.env.EVOLUTION_API_KEY || '').trim(),
  appBrandName: (process.env.APP_BRAND_NAME || 'WhatzappGateway').trim(),
  sessionsDir: resolveSessionsDir(process.env.SESSIONS_DIR),
  sendDelayMs: Math.max(300, Number(process.env.SEND_DELAY_MS || 1500)),
  defaultTimezone: (process.env.DEFAULT_TIMEZONE || 'America/Belem').trim(),
  bodyLimit: (process.env.BODY_LIMIT || '10mb').trim(),
  corsOrigin: (process.env.CORS_ORIGIN || '*').trim(),
  webhookUrl: (process.env.WEBHOOK_URL || '').trim(),
  webhookSecret: (process.env.WEBHOOK_SECRET || '').trim(),
  keepAliveUrl: (process.env.KEEPALIVE_URL || process.env.RENDER_KEEPALIVE_URL || '').trim()
};
