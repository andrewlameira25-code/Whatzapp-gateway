import { config } from '../config/env.js';

/**
 * Rate Limiter leve em memória (janela fixa de 60s por IP)
 * para proteger o gateway contra loops acidentais de disparo.
 */
export function createRateLimiter(maxPerMinute = config.rateLimitPerMin) {
  const buckets = new Map();

  return function rateLimitMiddleware(req, res, next) {
    const ip =
      String(req.headers['x-forwarded-for'] || '')
        .split(',')[0]
        .trim() ||
      req.socket?.remoteAddress ||
      'unknown';

    const now = Date.now();
    let bucket = buckets.get(ip);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + 60_000 };
      buckets.set(ip, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, maxPerMinute - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(maxPerMinute));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > maxPerMinute) {
      res.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Muitas requisições neste minuto. Aguarde alguns segundos e tente novamente.'
      });
      return;
    }

    // Limpeza periódica para evitar crescimento de memória
    if (buckets.size > 2000) {
      for (const [key, val] of buckets.entries()) {
        if (val.resetAt <= now) buckets.delete(key);
      }
    }

    next();
  };
}
