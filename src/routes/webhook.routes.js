import { Router } from 'express';
import { config } from '../config/env.js';
import { dispatchWebhook } from '../webhooks/webhookDispatcher.js';

export function createWebhookRouter(manager) {
  const router = Router();

  // Testa entrega de webhook (global ou de uma instância específica)
  router.post('/api/v1/webhooks/test', async (req, res, next) => {
    try {
      const instanceName =
        typeof req.body?.instanceName === 'string' ? req.body.instanceName.trim() : '';
      const customUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const customSecret = typeof req.body?.secret === 'string' ? req.body.secret.trim() : undefined;

      let urlOverride = customUrl;
      let secretOverride = customSecret;

      if (!urlOverride && instanceName && typeof manager.getInstanceWebhook === 'function') {
        const instWh = manager.getInstanceWebhook(instanceName);
        if (instWh.webhookUrl) {
          urlOverride = instWh.webhookUrl;
          secretOverride = instWh.webhookSecret;
        }
      }

      const finalUrl = urlOverride || config.webhookUrl;
      if (!finalUrl) {
        res.status(400).json({
          error: 'WEBHOOK_NOT_CONFIGURED',
          message: 'Informe uma URL de webhook ou configure WEBHOOK_URL no .env.'
        });
        return;
      }

      const result = await dispatchWebhook(
        'webhook.ping',
        {
          instanceName: instanceName || 'global',
          message: 'Teste de entrega Whatzapp-gateway v1.1'
        },
        {
          urlOverride: finalUrl,
          secretOverride,
          retries: 1
        }
      );

      res.json({
        ok: Boolean(result.delivered),
        targetUrl: finalUrl,
        ...result
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
