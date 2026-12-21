import crypto from 'crypto';
import { config } from '../config/env.js';

/**
 * Dispara eventos de ciclo de vida das instâncias via HTTP POST para o sistema consumidor.
 * Se WEBHOOK_SECRET estiver configurado, inclui assinatura HMAC-SHA256 em `X-Webhook-Signature`.
 */
export async function dispatchWebhook(event, payload) {
  if (!config.webhookUrl) return;

  const body = JSON.stringify({
    event,
    timestamp: new Date().toISOString(),
    data: payload
  });

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': `${config.appBrandName}/1.0`
  };

  if (config.webhookSecret) {
    const signature = crypto
      .createHmac('sha256', config.webhookSecret)
      .update(body)
      .digest('hex');
    headers['X-Webhook-Signature'] = `sha256=${signature}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    await fetch(config.webhookUrl, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    });
  } catch (err) {
    console.warn(`[Webhook:WARN] Falha ao enviar evento ${event}:`, err?.message || err);
  } finally {
    clearTimeout(timer);
  }
}
