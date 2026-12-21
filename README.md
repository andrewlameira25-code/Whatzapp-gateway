# Whatzapp-gateway `v1.1`

Gateway **modular, leve e multi-instância** de WhatsApp baseado em **Node.js + Baileys v7** (zero Docker obrigatório, zero banco de dados externo), com **Painel Web embutido (`/dashboard`)**, **Webhooks bidirecionais (`message.received`)**, **Auditoria com reenvio em 1 clique**, **Verificador de Números** e **SDK JS/TS instalável direto via Git**.

> **Compatibilidade dupla:** expõe rotas modernas (`/api/v1/*`) e rotas compatíveis com **Evolution API v2** (`/instance/*`, `/message/*`) simultaneamente.

---

## Recursos Principais (v1.1 Beta Completa)

- **Painel Web Embutido (`/dashboard`):** gere QR Code ou código de 8 dígitos, acompanhe instâncias conectadas, envie texto/mídia de teste, configure webhooks por instância, verifique números e audite/reenvie falhas direto pelo navegador.
- **Multi-Projeto no Mesmo Gateway:** cada instância pode ter seu próprio `webhookUrl`, `webhookSecret` e regra de `ignoreGroups` (padrão: ignora grupos `@g.us`).
- **Recebimento de Mensagens (`message.received`):** escuta mensagens recebidas (texto, legenda de imagem/PDF/vídeo, áudio, respostas de botão/lista) e envia `POST` assinado com **HMAC-SHA256** + **retry automático (3×)**.
- **Envio Completo + Anti-Ban:**
  - Texto simples com simulação opcional de **"digitando..."** (`typingMs`).
  - Imagem, Documento (PDF) e Áudio por URL ou Base64.
  - Broadcast em lote com variáveis `{nome}`, `{link}`, delay aleatório humanizado (4s–7s) e parada automática após falhas consecutivas.
  - Rate Limit por IP (`RATE_LIMIT_PER_MIN`).
- **Auditoria Leve (`logs/audit.jsonl`):** grava os últimos 500 eventos com rotação automática, KPIs 24h, **Reenviar em 1 clique** e **Exportar CSV**.
- **Verificador de Números:** checa até 50 telefones por chamada antes de disparar campanhas.
- **Contrato OpenAPI 3.0:** disponível em `GET /api/v1/docs.json` para importar no Postman/Insomnia ou entregar a outra IA.
- **SDK Instalável via Git:** `npm i github:andrewlameira25-code/Whatzapp-gateway`.

---

## Instalação Rápida do Servidor (2 minutos)

```bash
git clone https://github.com/andrewlameira25-code/Whatzapp-gateway.git
cd Whatzapp-gateway
cp .env.example .env
# Edite o .env e defina uma API_KEY forte
npm install
npm start
```

Depois abra no navegador:
- **Painel Web:** `http://localhost:8080/dashboard`
- **Health Check:** `http://localhost:8080/api/v1/health`
- **OpenAPI Spec:** `http://localhost:8080/api/v1/docs.json`
- **Apresentação completa (offline):** abra `apresentacao.html` diretamente no navegador (também pronta para imprimir/salvar em PDF).

Rodar testes automatizados:
```bash
npm test
```

### Rodar com Docker
```bash
docker build -t whatzapp-gateway .
docker run -d --name whatzapp-gateway \
  -p 8080:8080 \
  -e API_KEY="sua-chave-secreta-forte" \
  -e APP_BRAND_NAME="MeuApp" \
  -v $(pwd)/sessions:/app/sessions \
  -v $(pwd)/logs:/app/logs \
  whatzapp-gateway
```

---

## Como Instalar o SDK em Qualquer Projeto Seu

Instale direto do seu repositório GitHub (sem precisar copiar pastas):

```bash
npm install github:andrewlameira25-code/Whatzapp-gateway
```

### Exemplo 1 — Enviar mensagens, mídia, verificar números e broadcast
```ts
import { WhatsAppGatewayClient } from 'whatzapp-gateway';

const zap = new WhatsAppGatewayClient({
  baseUrl: 'https://sua-api-zap.com',
  apiKey: process.env.API_KEY!
});

// Conectar (QR Code ou código de 8 dígitos)
const { base64 } = await zap.connect('loja_principal');

// Verificar se números possuem WhatsApp
const check = await zap.checkNumbers('loja_principal', ['91987642600']);

// Enviar texto simulando "digitando..." por 1.5s
await zap.sendText('loja_principal', '5591987642600', 'Olá! Pedido confirmado.', {
  typingMs: 1500
});

// Enviar PDF ou Imagem
await zap.sendMedia('loja_principal', {
  number: '5591987642600',
  mediaType: 'document',
  media: 'https://meusite.com/comprovante.pdf',
  fileName: 'comprovante.pdf',
  caption: 'Segue seu comprovante!'
});

// Configurar webhook específico desta instância
await zap.setInstanceWebhook('loja_principal', {
  webhookUrl: 'https://meusite.com/api/whatsapp-webhook',
  webhookSecret: process.env.WEBHOOK_SECRET!,
  ignoreGroups: true
});
```

### Exemplo 2 — Receber mensagens e construir Chatbot (Express + HMAC)
```ts
import express from 'express';
import { WhatsAppGatewayClient, verifyWebhookSignature } from 'whatzapp-gateway';

const app = express();
const zap = new WhatsAppGatewayClient({
  baseUrl: process.env.ZAP_URL!,
  apiKey: process.env.ZAP_API_KEY!
});

app.post('/api/whatsapp-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const signature = req.header('X-Webhook-Signature');
  if (!verifyWebhookSignature(req.body, signature, process.env.WEBHOOK_SECRET!)) {
    return res.status(401).json({ error: 'Assinatura inválida' });
  }

  const payload = JSON.parse(req.body.toString('utf8'));
  if (payload.event === 'message.received') {
    const { instanceName, from, text, pushName } = payload.data;
    if (text.toLowerCase().includes('oi')) {
      await zap.sendText(instanceName, from, `Olá ${pushName || ''}! Como posso ajudar?`, {
        typingMs: 1200
      });
    }
  }

  res.json({ received: true });
});
```

---

## Referência da API REST

Header obrigatório (exceto `/health`, `/dashboard` e `/api/v1/docs.json`): `apikey: <API_KEY>` ou `Authorization: Bearer <API_KEY>`.

| Método | Rota `/api/v1` | Alias Evolution v2 | Descrição |
|---|---|---|---|
| `GET` | `/dashboard` | — | Painel Web embutido (login com `API_KEY`) |
| `GET` | `/api/v1/health` | `/health` | Saúde, uptime e instâncias conectadas (público) |
| `GET` | `/api/v1/docs.json` | — | Especificação OpenAPI 3.0 (público) |
| `GET` | `/api/v1/instances` | `/instance/list` | Lista todas as instâncias |
| `POST` | `/api/v1/instances` | `/instance/create` | Cria/conecta instância (QR ou 8 dígitos) |
| `GET` | `/api/v1/instances/:name/status` | `/instance/connectionState/:name` | Estado atual (`open`, `connecting`, `close`) |
| `GET/PUT` | `/api/v1/instances/:name/webhook` | — | Lê ou configura webhook específico da instância |
| `DELETE` | `/api/v1/instances/:name` | `/instance/logout/:name` | Desconecta e remove sessão |
| `POST` | `/api/v1/messages/:name/text` | `/message/sendText/:name` | Envia texto (`{ number, text, typingMs? }`) |
| `POST` | `/api/v1/messages/:name/media` | `/message/sendMedia/:name` | Envia imagem/PDF/áudio (`{ number, mediaType, media, caption?, fileName? }`) |
| `POST` | `/api/v1/messages/:name/broadcast` | — | Envio em lote com templates e proteção anti-ban |
| `POST` | `/api/v1/contacts/:name/check` | — | Verifica se até 50 números existem no WhatsApp |
| `POST` | `/api/v1/webhooks/test` | — | Dispara `webhook.ping` e mede latência/HTTP status |
| `GET` | `/api/v1/audit` | — | Lista logs de auditoria + KPIs 24h |
| `GET` | `/api/v1/audit/export.csv` | — | Exporta auditoria em CSV |
| `POST` | `/api/v1/audit/:id/retry` | — | Reenvia mensagem que falhou em 1 clique |

---

## Segurança

- **Nunca versione `.env`, `sessions/` ou `logs/`** (protegidos no `.gitignore`).
- Use `API_KEY` e `WEBHOOK_SECRET` aleatórios (32+ caracteres).
- Em produção, exponha sempre atrás de HTTPS (Nginx, Caddy, Cloudflare Tunnel ou Ngrok).
