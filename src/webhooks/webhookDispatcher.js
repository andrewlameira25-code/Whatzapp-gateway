import crypto from 'crypto';
import { config } from '../config/env.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function signWebhookPayload(rawBody, secret) {
  const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

/**
 * Dispara eventos via HTTP POST com assinatura HMAC-SHA256 e retry automático
 * (até 3 tentativas com backoff 2s -> 5s -> 10s).
 * Suporta override de URL/secret por instância.
 */
export async function dispatchWebhook(
  event,
  payload,
  { urlOverride, secretOverride, retries = 3, auditStore } = {}
) {
  const targetUrl = (urlOverride || config.webhookUrl || '').trim();
  if (!targetUrl) return { delivered: false, skipped: true };

  const secret = (secretOverride !== undefined ? secretOverride : config.webhookSecret || '').trim();
  const body = JSON.stringify({
    event,
    timestamp: new Date().toISOString(),
    data: payload
  });

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': `${config.appBrandName}/1.1`,
    'X-Gateway-Event': event
  };

  if (secret) {
    headers['X-Webhook-Signature'] = signWebhookPayload(body, secret);
  }

  const backoffMs = [2000, 5000, 10000];
  let lastStatus = 0;
  let lastError = '';
  const started = Date.now();

  for (let attempt = 0; attempt < Math.max(1, retries); attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal
      });
      lastStatus = res.status;
      clearTimeout(timer);

      if (res.ok) {
        return {
          delivered: true,
          status: res.status,
          latencyMs: Date.now() - started,
          attempts: attempt + 1
        };
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err.message : 'Erro de rede';
    }

    if (attempt < retries - 1) {
      await sleep(backoffMs[attempt] || 5000);
    }
  }

  console.warn(`[Webhook:WARN] Falha ao entregar ${event} em ${targetUrl}: ${lastError}`);
  if (auditStore) {
    auditStore.record({
      instanceName: payload?.instanceName || 'system',
      type: `webhook:${event}`,
      to: targetUrl,
      status: 'failed',
      preview: `Falha ao entregar webhook ${event}`,
      error: lastError
    });
  }

  return {
    delivered: false,
    status: lastStatus,
    latencyMs: Date.now() - started,
    error: lastError,
    attempts: Math.max(1, retries)
  };
}
