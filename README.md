# Whatzapp-gateway

Gateway **modular, leve e multi-instância** de WhatsApp baseado em **Node.js + Baileys v7** (zero Docker obrigatório, zero Postgres/Redis), pronto para copiar e plugar em qualquer projeto via **API REST** ou **SDK JS/TS**.

> **Compatibilidade dupla:** expõe rotas modernas (`/api/v1/*`) e rotas compatíveis com **Evolution API v2** (`/instance/*`, `/message/*`) simultaneamente.

---

## Recursos Principais

- **Multi-instância real:** conecte quantos números quiser isolados em `sessions/<instanceName>` com restauração automática ao reiniciar.
- **Conexão via QR Code ou Código de 8 dígitos (1 celular):** suporta leitura de QR Code (base64 Data URI) e pareamento por número de telefone (`pairingCode`).
- **Baileys v7 + Protocolo LID:** usa `makeCacheableSignalKeyStore` e resolução automática de JID com/sem 9º dígito para números brasileiros (`55 + DDD`).
- **Envio de Texto, Mídia e Broadcast Anti-Ban:**
  - Texto simples com fila sequencial por instância.
  - Imagem, Documento (PDF) e Áudio por URL ou Base64.
  - Disparo em lote (`broadcast`) com variáveis `{nome}`, `{link}`, delay aleatório humanizado (4s–7s) e parada automática após falhas consecutivas.
- **Webhooks opcionais com HMAC-SHA256:** avisa seu sistema em `instance.connected`, `instance.disconnected` e `instance.qr`.
- **SDK plug-and-play (`sdk/index.js` + `sdk/index.d.ts`):** zero dependências externas, funciona em Node 18+ e TypeScript.
- **Pronto para produção:** `Dockerfile` incluso + scripts de segundo plano para Windows (`scripts/`).

---

## Estrutura Modular

```text
Whatzapp-gateway/
├── .env.example                 # Configurações (PORT, API_KEY, WEBHOOK_URL, etc.)
├── Dockerfile                   # Deploy em 1 comando (VPS, Railway, Render, Fly.io)
├── package.json
├── src/
│   ├── server.js                # Bootstrap HTTP, KeepAlive e restauração de sessões
│   ├── app.js                   # Montagem do app Express
│   ├── config/env.js            # Variáveis de ambiente centralizadas
│   ├── core/
│   │   ├── instanceManager.js   # Motor multi-instância Baileys v7 + fila de envio
│   │   ├── phoneUtils.js        # Normalização BR/Intl e resolução de JID
│   │   └── templateEngine.js    # Variáveis {chave}, janela comercial e delay anti-ban
│   ├── middlewares/
│   │   ├── auth.js              # Autenticação timing-safe (`apikey` ou `Bearer`)
│   │   ├── cors.js              # Controle de CORS configurável
│   │   └── errorHandler.js      # Respostas de erro padronizadas
│   ├── routes/
│   │   ├── health.routes.js     # GET /health e /api/v1/health
│   │   ├── instance.routes.js   # Criar, conectar, status, listar e desconectar
│   │   └── message.routes.js    # Texto, mídia e broadcast em lote
│   └── webhooks/
│       └── webhookDispatcher.js # Disparo assíncrono com assinatura HMAC-SHA256
├── sdk/
│   ├── index.js                 # Cliente JS plug-and-play
│   └── index.d.ts               # Tipagem TypeScript completa
├── scripts/                     # Scripts PowerShell para rodar oculto no Windows
└── tests/gateway.test.js        # Testes automatizados nativos (`node --test`)
```

---

## Instalação Rápida (2 minutos)

```bash
git clone https://github.com/andrewlameira25-code/Whatzapp-gateway.git
cd Whatzapp-gateway
cp .env.example .env
# Edite o .env e defina uma API_KEY forte
npm install
npm start
```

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
  whatzapp-gateway
```

---

## Como Plugar em Qualquer Projeto (SDK JS/TS)

Copie a pasta `sdk/` para o seu projeto (ou importe diretamente):

```ts
import { WhatsAppGatewayClient } from './sdk';

const zap = new WhatsAppGatewayClient({
  baseUrl: 'http://localhost:8080',
  apiKey: process.env.API_KEY!
});

// 1. Conectar uma instância (retorna base64 do QR Code)
const { base64 } = await zap.connect('loja_principal');

// Ou conectar via código de 8 dígitos (1 celular)
const { pairingCode } = await zap.connect('loja_principal', {
  pairingPhone: '5591987642600'
});

// 2. Enviar texto
await zap.sendText('loja_principal', '5591987642600', 'Olá! Seu pedido foi confirmado.');

// 3. Enviar imagem ou PDF (URL ou Base64)
await zap.sendMedia('loja_principal', {
  number: '5591987642600',
  mediaType: 'document',
  media: 'https://meusite.com/comprovante.pdf',
  fileName: 'comprovante.pdf',
  caption: 'Segue seu comprovante!'
});

// 4. Broadcast segmentado com delay anti-ban (4s a 7s)
await zap.sendBroadcast(
  'loja_principal',
  [
    { number: '5591987642600', vars: { nome: 'Ana', link: 'https://meusite.com/ana' } }
  ],
  'Oi {nome}! Confira sua novidade em {link}',
  { minDelayMs: 4000, maxDelayMs: 7000, maxConsecutiveFailures: 5 }
);
```

---

## Referência da API REST

Todas as rotas (exceto `/health`) aceitam o header `apikey: <API_KEY>` ou `Authorization: Bearer <API_KEY>`.

| Método | Rota Moderna (`/api/v1`) | Alias Evolution v2 | Descrição |
|---|---|---|---|
| `GET` | `/api/v1/health` | `/health` | Saúde, uptime e resumo das instâncias (público) |
| `GET` | `/api/v1/instances` | `/instance/list` | Lista todas as instâncias carregadas |
| `POST` | `/api/v1/instances` | `/instance/create` | Cria/inicia instância (`{ instanceName, pairingPhone? }`) |
| `GET` | `/api/v1/instances/:name/connect` | `/instance/connect/:name` | Obtém QR Code ou `pairingCode` (`?number=...`) |
| `GET` | `/api/v1/instances/:name/status` | `/instance/connectionState/:name` | Estado atual (`open`, `connecting`, `close`) e `owner` |
| `DELETE` | `/api/v1/instances/:name` | `/instance/logout/:name` | Desconecta e remove credenciais da sessão |
| `POST` | `/api/v1/messages/:name/text` | `/message/sendText/:name` | Envia texto (`{ number, text }`) |
| `POST` | `/api/v1/messages/:name/media` | `/message/sendMedia/:name` | Envia imagem/PDF/áudio (`{ number, mediaType, media, caption?, fileName? }`) |
| `POST` | `/api/v1/messages/:name/broadcast` | — | Envio em lote com templates e proteção anti-ban |

### Exemplo rápido com cURL
```bash
curl -X POST http://localhost:8080/api/v1/messages/loja_principal/text \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sua-chave-secreta-forte" \
  -d '{"number":"5591987642600","text":"Olá do Whatzapp-gateway!"}'
```

---

## Webhooks (Opcional)

Defina `WEBHOOK_URL` e `WEBHOOK_SECRET` no `.env`. O gateway enviará `POST` JSON nos eventos:
- `instance.qr`
- `instance.connected`
- `instance.disconnected`

Valide a autenticidade comparando o header `X-Webhook-Signature` (`sha256=<hmac>`) com o HMAC-SHA256 do corpo da requisição usando `WEBHOOK_SECRET`.

---

## Segurança

- **Nunca versione `.env` ou `sessions/`** (já protegidos no `.gitignore`).
- Use sempre uma `API_KEY` aleatória longa (32+ caracteres).
- Em produção, exponha sempre atrás de HTTPS (Nginx, Caddy, Cloudflare Tunnel ou Ngrok).
