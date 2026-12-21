import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

// Define API_KEY antes de carregar config/app
process.env.API_KEY = 'test-secret-key-123';

const { createApp } = await import('../src/app.js');
const { AuditStore } = await import('../src/core/auditStore.js');
const { buildPhoneCandidates, normalizeDigits, sanitizeInstanceName } = await import(
  '../src/core/phoneUtils.js'
);
const { isWithinBusinessHours, randomHumanDelayMs, renderTemplate } = await import(
  '../src/core/templateEngine.js'
);
const { signWebhookPayload } = await import('../src/webhooks/webhookDispatcher.js');
const { WhatsAppGatewayClient, verifyWebhookSignature } = await import('../sdk/index.js');

describe('Core utilities & Security', () => {
  it('sanitiza instanceName removendo caracteres perigosos', () => {
    assert.equal(sanitizeInstanceName('../admin; rm -rf /'), 'adminrm-rf');
    assert.equal(sanitizeInstanceName('cliente_01-prod'), 'cliente_01-prod');
  });

  it('normaliza telefones brasileiros e gera variações com/sem 9º dígito', () => {
    assert.equal(normalizeDigits('(91) 98764-2600'), '5591987642600');
    const candidates = buildPhoneCandidates('91987642600');
    assert.deepEqual(candidates, ['5591987642600', '559187642600']);
  });

  it('renderiza templates com variáveis case-insensitive', () => {
    const out = renderTemplate('Oi {nome}! Seu link é {link} ({NOME}).', {
      nome: 'Ana',
      link: 'https://exemplo.com'
    });
    assert.equal(out, 'Oi Ana! Seu link é https://exemplo.com (Ana).');
  });

  it('valida janela comercial corretamente em America/Belem', () => {
    assert.equal(isWithinBusinessHours(new Date('2026-12-21T12:00:00Z')), true); // 09:00 Belém
    assert.equal(isWithinBusinessHours(new Date('2026-12-21T06:00:00Z')), false); // 03:00 Belém
  });

  it('gera delay anti-ban dentro do intervalo especificado', () => {
    for (let i = 0; i < 15; i += 1) {
      const ms = randomHumanDelayMs(4000, 7000);
      assert.ok(ms >= 4000 && ms <= 7000);
    }
  });

  it('assina e valida webhook HMAC-SHA256 via verifyWebhookSignature', () => {
    const raw = JSON.stringify({ event: 'message.received', data: { text: 'Oi' } });
    const sig = signWebhookPayload(raw, 'meu-segredo');
    assert.equal(verifyWebhookSignature(raw, sig, 'meu-segredo'), true);
    assert.equal(verifyWebhookSignature(raw, sig, 'segredo-errado'), false);
    assert.equal(verifyWebhookSignature(raw + 'x', sig, 'meu-segredo'), false);
  });
});

describe('HTTP API v1.1 + Dashboard + Auditoria + SDK integration', () => {
  let server;
  let baseUrl;
  let tmpDir;
  let auditStore;
  const webhooksMap = new Map();

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-test-'));
    auditStore = new AuditStore(tmpDir, 50);

    const fakeManager = {
      auditStore,
      listInstances: () => [{ instanceName: 'demo', state: 'open', owner: '5591987642600' }],
      getInstanceState: (name) => ({ instanceName: name, state: 'open', owner: '5591987642600' }),
      getInstanceWebhook: (name) =>
        webhooksMap.get(name) || { webhookUrl: '', webhookSecret: '', ignoreGroups: true },
      setInstanceWebhook: (name, cfg) => {
        webhooksMap.set(name, cfg);
        return cfg;
      },
      startInstance: async (name) => ({
        instanceName: name,
        state: 'connecting',
        qrBase64: 'data:image/png;base64,FAKEQR'
      }),
      sendText: async (name, number, text) => {
        const id = `msg_${number}_${text.length}`;
        auditStore.record({
          instanceName: name,
          type: 'text',
          to: number,
          status: 'sent',
          preview: text,
          messageId: id
        });
        return { id, resolvedJid: `${number}@s.whatsapp.net` };
      },
      sendMedia: async (_name, { number }) => ({
        id: `media_${number}`,
        resolvedJid: `${number}@s.whatsapp.net`
      }),
      checkNumbers: async (_name, numbers) =>
        numbers.map((n) => ({
          input: n,
          normalized: normalizeDigits(n),
          exists: true,
          jid: `${normalizeDigits(n)}@s.whatsapp.net`
        })),
      logoutInstance: async (name) => ({ status: 'logged_out', instanceName: name })
    };

    const app = createApp(fakeManager);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('expõe /health, /dashboard e /api/v1/docs.json publicamente e bloqueia rotas privadas sem API Key', async () => {
    const [healthRes, dashRes, docsRes, unauthRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/health`),
      fetch(`${baseUrl}/dashboard`),
      fetch(`${baseUrl}/api/v1/docs.json`),
      fetch(`${baseUrl}/api/v1/instances`)
    ]);

    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.version, '1.1.0');
    assert.equal(health.connectedCount, 1);

    assert.equal(dashRes.status, 200);
    const html = await dashRes.text();
    assert.ok(html.includes('Whatzapp-gateway'));

    assert.equal(docsRes.status, 200);
    const openapi = await docsRes.json();
    assert.equal(openapi.openapi, '3.0.3');

    assert.equal(unauthRes.status, 401);
  });

  it('funciona de ponta a ponta via SDK (texto, mídia, broadcast, webhook por instância, checkNumbers e auditoria/retry)', async () => {
    const client = new WhatsAppGatewayClient({ baseUrl, apiKey: 'test-secret-key-123' });

    const list = await client.listInstances();
    assert.equal(list.instances.length, 1);

    const conn = await client.connect('loja_01');
    assert.equal(conn.base64, 'data:image/png;base64,FAKEQR');

    const sent = await client.sendText('demo', '91987642600', 'Olá teste!', { typingMs: 1000 });
    assert.equal(sent.ok, true);

    const media = await client.sendMedia('demo', {
      number: '91987642600',
      mediaType: 'image',
      media: 'https://exemplo.com/foto.jpg',
      caption: 'Confira!'
    });
    assert.equal(media.ok, true);

    const broadcast = await client.sendBroadcast(
      'demo',
      [{ number: '91987642600', vars: { nome: 'Andrew' } }],
      'Oi {nome}!',
      { minDelayMs: 500, maxDelayMs: 500 }
    );
    assert.equal(broadcast.sent, 1);

    // Webhook por instância
    const savedWh = await client.setInstanceWebhook('demo', {
      webhookUrl: 'https://meusite.com/webhook',
      webhookSecret: 'segredo123',
      ignoreGroups: true
    });
    assert.equal(savedWh.ok, true);
    assert.equal(savedWh.hasSecret, true);

    // Verificador de números
    const check = await client.checkNumbers('demo', ['91987642600']);
    assert.equal(check.results[0].exists, true);

    // Auditoria + reenvio de falha
    const failedEntry = auditStore.record({
      instanceName: 'demo',
      type: 'text',
      to: '5591987642600',
      status: 'failed',
      preview: 'Mensagem que falhou',
      error: 'Timeout simulado',
      retryPayload: { kind: 'text', number: '5591987642600', text: 'Mensagem que falhou' }
    });

    const audit = await client.getAuditLogs({ instanceName: 'demo', limit: 20 });
    assert.ok(audit.logs.length >= 2);
    assert.ok(audit.kpis.failed24h >= 1);

    const retried = await client.retryAuditLog(failedEntry.id);
    assert.equal(retried.ok, true);

    const csvRes = await fetch(`${baseUrl}/api/v1/audit/export.csv`, {
      headers: { apikey: 'test-secret-key-123' }
    });
    assert.equal(csvRes.status, 200);
    const csv = await csvRes.text();
    assert.ok(csv.includes('instanceName'));
  });
});
