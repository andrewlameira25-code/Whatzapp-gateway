/**
 * SDK oficial plug-and-play do Whatzapp-gateway.
 * Funciona em Node.js 18+ (ESM/CJS) e navegadores modernos sem dependências externas.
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

  sendText(instanceName, number, text) {
    return this.request(`/api/v1/messages/${encodeURIComponent(instanceName)}/text`, {
      method: 'POST',
      body: JSON.stringify({ number, text })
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
    { minDelayMs = 4000, maxDelayMs = 7000, maxConsecutiveFailures = 5 } = {}
  ) {
    return this.request(`/api/v1/messages/${encodeURIComponent(instanceName)}/broadcast`, {
      method: 'POST',
      body: JSON.stringify({
        recipients,
        template,
        minDelayMs,
        maxDelayMs,
        maxConsecutiveFailures
      })
    });
  }
}

export default WhatsAppGatewayClient;
