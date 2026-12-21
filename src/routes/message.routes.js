import { Router } from 'express';
import { randomHumanDelayMs, renderTemplate } from '../core/templateEngine.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createMessageRouter(manager) {
  const router = Router();

  // Enviar mensagem de texto simples (suporta typingMs opcional para simular "digitando...")
  router.post(
    ['/api/v1/messages/:instanceName/text', '/message/sendText/:instanceName'],
    async (req, res, next) => {
      try {
        const { number, text, typingMs } = req.body || {};
        const sent = await manager.sendText(req.params.instanceName, number, text, { typingMs });
        res.json({
          ok: true,
          key: { id: sent.id },
          id: sent.id,
          resolvedJid: sent.resolvedJid
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Enviar mídia (imagem, documento PDF ou áudio por URL ou base64)
  router.post(
    ['/api/v1/messages/:instanceName/media', '/message/sendMedia/:instanceName'],
    async (req, res, next) => {
      try {
        const { number, mediaType, media, caption, fileName, mimetype } = req.body || {};
        const sent = await manager.sendMedia(req.params.instanceName, {
          number,
          mediaType,
          media,
          caption,
          fileName,
          mimetype
        });
        res.json({
          ok: true,
          key: { id: sent.id },
          id: sent.id,
          resolvedJid: sent.resolvedJid
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Disparo em lote (Broadcast) com variáveis de template, delay anti-ban e parada após falhas consecutivas
  router.post('/api/v1/messages/:instanceName/broadcast', async (req, res, next) => {
    try {
      const {
        recipients,
        template,
        minDelayMs = 4000,
        maxDelayMs = 7000,
        maxConsecutiveFailures = 5,
        typingMs = 0
      } = req.body || {};

      if (!Array.isArray(recipients) || recipients.length === 0 || !String(template || '').trim()) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Informe recipients (array não vazio) e template.'
        });
        return;
      }

      let sent = 0;
      let failed = 0;
      let consecutiveFailures = 0;
      let abortedByFailures = false;
      const results = [];

      for (let i = 0; i < recipients.length; i += 1) {
        const item = recipients[i];
        const number = typeof item === 'string' ? item : item?.number;
        const vars = typeof item === 'object' && item !== null ? item.vars || item : {};
        const messageText = renderTemplate(template, vars);

        try {
          const sentRes = await manager.sendText(req.params.instanceName, number, messageText, {
            typingMs,
            auditType: 'broadcast'
          });
          sent += 1;
          consecutiveFailures = 0;
          results.push({ number, ok: true, id: sentRes.id });
        } catch (err) {
          failed += 1;
          consecutiveFailures += 1;
          results.push({
            number,
            ok: false,
            error: err instanceof Error ? err.message : 'Falha no envio.'
          });

          if (consecutiveFailures >= Math.max(1, Number(maxConsecutiveFailures) || 5)) {
            abortedByFailures = true;
            break;
          }
        }

        if (i < recipients.length - 1) {
          await sleep(randomHumanDelayMs(minDelayMs, maxDelayMs));
        }
      }

      res.json({
        ok: true,
        totalTargets: recipients.length,
        sent,
        failed,
        abortedByFailures,
        results
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
