import { Router } from 'express';
import { config } from '../config/env.js';

export function createHealthRouter(manager, startedAtIso) {
  const router = Router();

  router.get(['/', '/health', '/api/v1/health'], (_req, res) => {
    const list = manager.listInstances();
    const connectedCount = list.filter((i) => i.state === 'open').length;

    res.json({
      status: 'ok',
      service: 'whatzapp-gateway',
      version: '1.1.0',
      brand: config.appBrandName,
      engine: 'baileys-v7-modular',
      dashboardUrl: '/dashboard',
      docsUrl: '/api/v1/docs.json',
      startedAt: startedAtIso,
      uptimeSeconds: Math.floor(process.uptime()),
      instancesCount: list.length,
      connectedCount,
      instances: list
    });
  });

  // Especificação OpenAPI 3.0 leve para importar no Postman/Insomnia ou passar para outra IA
  router.get('/api/v1/docs.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'Whatzapp-gateway API',
        version: '1.1.0',
        description:
          'Gateway modular e multi-instância de WhatsApp (Baileys v7) com webhooks, mídia, broadcast anti-ban e auditoria.'
      },
      components: {
        securitySchemes: {
          ApiKeyHeader: { type: 'apiKey', in: 'header', name: 'apikey' },
          BearerAuth: { type: 'http', scheme: 'bearer' }
        }
      },
      security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
      paths: {
        '/api/v1/health': { get: { summary: 'Status de saúde e instâncias conectadas (público)' } },
        '/api/v1/instances': {
          get: { summary: 'Lista todas as instâncias' },
          post: { summary: 'Cria/inicia instância (QR Code ou código de 8 dígitos)' }
        },
        '/api/v1/instances/{instanceName}/status': {
          get: { summary: 'Status atual da instância' }
        },
        '/api/v1/instances/{instanceName}/webhook': {
          get: { summary: 'Consulta webhook configurado da instância' },
          put: { summary: 'Define webhook específico da instância (multi-projeto)' }
        },
        '/api/v1/instances/{instanceName}': {
          delete: { summary: 'Desconecta e apaga sessão' }
        },
        '/api/v1/messages/{instanceName}/text': {
          post: { summary: 'Envia mensagem de texto (suporta typingMs)' }
        },
        '/api/v1/messages/{instanceName}/media': {
          post: { summary: 'Envia imagem, PDF/documento ou áudio (URL ou base64)' }
        },
        '/api/v1/messages/{instanceName}/broadcast': {
          post: { summary: 'Disparo em lote com variáveis e proteção anti-ban' }
        },
        '/api/v1/contacts/{instanceName}/check': {
          post: { summary: 'Verifica se números existem no WhatsApp (até 50)' }
        },
        '/api/v1/webhooks/test': {
          post: { summary: 'Dispara webhook.ping e retorna status/latência' }
        },
        '/api/v1/audit': {
          get: { summary: 'Lista logs de auditoria com KPIs 24h' }
        },
        '/api/v1/audit/export.csv': {
          get: { summary: 'Exporta auditoria em CSV' }
        },
        '/api/v1/audit/{id}/retry': {
          post: { summary: 'Reenvia uma mensagem que falhou em 1 clique' }
        }
      }
    });
  });

  return router;
}
