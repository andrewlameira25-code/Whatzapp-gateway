import crypto from 'node:crypto';

/**
 * Valida a assinatura HMAC-SHA256 (`X-Webhook-Signature`) enviada pelo Whatzapp-gateway.
 * Use no seu endpoint de webhook para garantir que o evento veio do seu gateway.
 */
export function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!rawBody || !signatureHeader || !secret) return false;
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const expected = `sha256=${crypto.createHmac('sha256', String(secret)).update(bodyStr).digest('hex')}`;
  const bufA = Buffer.from(String(signatureHeader).trim());
  const bufB = Buffer.from(expected);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * SDK oficial plug-and-play do Whatzapp-gateway.
 * Instalável via: npm i github:andrewlameira25-code/Whatzapp-gateway
 */
export class WhatsAppGatewayClient {
  constructor({ baseUrl, apiKey, timeoutMs = 15000 }) {
    if (!baseUrl) throw new Error('baseUrl é obrigatório no WhatsAppGatewayClient.');
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.apiKey = String(apiKey || '').trim();
    this.timeoutMs = timeoutMs;
  }

  async request(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { apikey: this.apiKey, Authorization: `Bearer ${this.apiKey}` } : {}),
          'ngrok-skip-browser-warning': '1',
          ...(options.headers || {})
        },
        signal: controller.signal
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.message || `Erro HTTP ${res.status} no Whatzapp-gateway`);
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  health() {
    return this.request('/api/v1/health', { method: 'GET' });
  }

  listInstances() {
    return this.request('/api/v1/instances', { method: 'GET' });
  }

  connect(instanceName, { pairingPhone } = {}) {
    return this.request('/api/v1/instances', {
      method: 'POST',
      body: JSON.stringify({
        instanceName,
        ...(pairingPhone ? { pairingPhone } : {})
      })
    });
  }

  getStatus(instanceName) {
    return this.request(`/api/v1/instances/${encodeURIComponent(instanceName)}/status`, {
      method: 'GET'
    });
  }

  disconnect(instanceName) {
    return this.request(`/api/v1/instances/${encodeURIComponent(instanceName)}`, {
      method: 'DELETE'
    });
  }

  getInstanceWebhook(instanceName) {
    return this.request(`/api/v1/instances/${encodeURIComponent(instanceName)}/webhook`, {
      method: 'GET'
    });
  }

  setInstanceWebhook(instanceName, { webhookUrl = '', webhookSecret = '', ignoreGroups = true }) {
    return this.request(`/api/v1/instances/${encodeURIComponent(instanceName)}/webhook`, {
      method: 'PUT',
      body: JSON.stringify({ webhookUrl, webhookSecret, ignoreGroups })
    });
  }

  testWebhook({ instanceName, url, secret } = {}) {
    return this.request('/api/v1/webhooks/test', {
      method: 'POST',
      body: JSON.stringify({ instanceName, url, secret })
    });
  }

  checkNumbers(instanceName, numbers) {
    return this.request(`/api/v1/contacts/${encodeURIComponent(instanceName)}/check`, {
      method: 'POST',
      body: JSON.stringify({ numbers: Array.isArray(numbers) ? numbers : [numbers] })
    });
  }

  sendText(instanceName, number, text, { typingMs = 0 } = {}) {
    return this.request(`/api/v1/messages/${encodeURIComponent(instanceName)}/text`, {
      method: 'POST',
      body: JSON.stringify({ number, text, ...(typingMs ? { typingMs } : {}) })
    });
  }

  sendMedia(instanceName, { number, mediaType = 'image', media, caption, fileName, mimetype }) {
    return this.request(`/api/v1/messages/${encodeURIComponent(instanceName)}/media`, {
      method: 'POST',
      body: JSON.stringify({ number, mediaType, media, caption, fileName, mimetype })
    });
  }

  sendBroadcast(
    instanceName,
    recipients,
    template,
    { minDelayMs = 4000, maxDelayMs = 7000, maxConsecutiveFailures = 5, typingMs = 0 } = {}
  ) {
    return this.request(`/api/v1/messages/${encodeURIComponent(instanceName)}/broadcast`, {
      method: 'POST',
      body: JSON.stringify({
        recipients,
        template,
        minDelayMs,
        maxDelayMs,
        maxConsecutiveFailures,
        typingMs
      })
    });
  }

  getAuditLogs({ instanceName, status, type, limit = 50 } = {}) {
    const qs = new URLSearchParams();
    if (instanceName) qs.set('instanceName', instanceName);
    if (status) qs.set('status', status);
    if (type) qs.set('type', type);
    if (limit) qs.set('limit', String(limit));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/v1/audit${query}`, { method: 'GET' });
  }

  retryAuditLog(auditId) {
    return this.request(`/api/v1/audit/${encodeURIComponent(auditId)}/retry`, {
      method: 'POST'
    });
  }
}

export default WhatsAppGatewayClient;
