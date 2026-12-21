import crypto from 'crypto';
import { config } from '../config/env.js';

function safeEquals(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Autentica via header `apikey` (compatível com Evolution API)
 * ou `Authorization: Bearer <API_KEY>`.
 */
export function requireApiKey(req, res, next) {
  if (!config.apiKey) {
    res.status(500).json({
      error: 'API_KEY_NOT_CONFIGURED',
      message: 'Defina API_KEY no arquivo .env antes de receber chamadas.'
    });
    return;
  }

  const headerKey = String(req.headers.apikey || '').trim();
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerKey = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const provided = headerKey || bearerKey;

  if (!provided || !safeEquals(provided, config.apiKey)) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Chave de API ausente ou inválida.'
    });
    return;
  }

  next();
}
