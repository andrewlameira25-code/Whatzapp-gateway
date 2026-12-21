import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

// Define API_KEY antes de carregar config/app
process.env.API_KEY = 'test-secret-key-123';

const { createApp } = await import('../src/app.js');
const { buildPhoneCandidates, normalizeDigits, sanitizeInstanceName } = await import(
  '../src/core/phoneUtils.js'
);
const { isWithinBusinessHours, randomHumanDelayMs, renderTemplate } = await import(
  '../src/core/templateEngine.js'
);
const { WhatsAppGatewayClient } = await import('../sdk/index.js');

describe('Core utilities', () => {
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
});

describe('HTTP API + SDK integration', () => {
  let server;
  let baseUrl;

  const fakeManager = {
    listInstances: () => [{ instanceName: 'demo', state: 'open', owner: '5591987642600' }],
    getInstanceState: (name) => ({ instanceName: name, state: 'open', owner: '5591987642600' }),
    startInstance: async (name) => ({
      instanceName: name,
      state: 'connecting',
      qrBase64: 'data:image/png;base64,FAKEQR'
    }),
    sendText: async (_name, number, text) => ({
      id: `msg_${number}_${text.length}`,
      resolvedJid: `${number}@s.whatsapp.net`
    }),
    sendMedia: async (_name, { number }) => ({
      id: `media_${number}`,
      resolvedJid: `${number}@s.whatsapp.net`
    }),
    logoutInstance: async (name) => ({ status: 'logged_out', instanceName: name })
  };

  before(async () => {
    const app = createApp(fakeManager);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('expõe /health publicamente e bloqueia rotas privadas sem API Key', async () => {
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.connectedCount, 1);

    const unauthRes = await fetch(`${baseUrl}/api/v1/instances`);
    assert.equal(unauthRes.status, 401);
  });

  it('funciona de ponta a ponta usando o WhatsAppGatewayClient (SDK)', async () => {
    const client = new WhatsAppGatewayClient({ baseUrl, apiKey: 'test-secret-key-123' });

    const list = await client.listInstances();
    assert.equal(list.instances.length, 1);

    const conn = await client.connect('loja_01');
    assert.equal(conn.base64, 'data:image/png;base64,FAKEQR');

    const sent = await client.sendText('demo', '91987642600', 'Olá teste!');
    assert.equal(sent.ok, true);
    assert.ok(sent.id.startsWith('msg_'));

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
    assert.equal(broadcast.failed, 0);
  });
});
