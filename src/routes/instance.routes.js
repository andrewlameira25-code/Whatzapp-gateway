import { Router } from 'express';
import { sanitizeInstanceName } from '../core/phoneUtils.js';

export function createInstanceRouter(manager) {
  const router = Router();

  // Listar todas as instâncias ativas/carregadas
  router.get(['/api/v1/instances', '/instance/list'], (_req, res) => {
    res.json({ instances: manager.listInstances() });
  });

  // Criar ou conectar instância (QR Code ou Código de 8 dígitos)
  router.post(['/api/v1/instances', '/instance/create'], async (req, res, next) => {
    try {
      const instanceName = sanitizeInstanceName(req.body?.instanceName);
      const pairingPhone = req.body?.number || req.body?.pairingPhone;

      if (!instanceName) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'instanceName obrigatório.' });
        return;
      }

      const entry = await manager.startInstance(instanceName, { pairingPhone });
      res.json({
        instance: {
          instanceName: entry.instanceName,
          state: entry.state,
          owner: entry.owner
        },
        qrcode: {
          base64: entry.qrBase64,
          pairingCode: entry.pairingCode
        },
        base64: entry.qrBase64,
        pairingCode: entry.pairingCode
      });
    } catch (err) {
      next(err);
    }
  });

  // Conectar/obter QR ou código de pareamento
  router.get(
    ['/api/v1/instances/:instanceName/connect', '/instance/connect/:instanceName'],
    async (req, res, next) => {
      try {
        const instanceName = sanitizeInstanceName(req.params.instanceName);
        const pairingPhone =
          typeof req.query.number === 'string'
            ? req.query.number
            : typeof req.query.pairingPhone === 'string'
              ? req.query.pairingPhone
              : undefined;

        const entry = await manager.startInstance(instanceName, { pairingPhone });
        res.json({
          instance: {
            instanceName: entry.instanceName,
            state: entry.state,
            owner: entry.owner
          },
          base64: entry.qrBase64,
          pairingCode: entry.pairingCode
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Consultar status da instância
  router.get(
    ['/api/v1/instances/:instanceName/status', '/instance/connectionState/:instanceName'],
    (req, res) => {
      const info = manager.getInstanceState(req.params.instanceName);
      res.json({ instance: info });
    }
  );

  // Obter e configurar webhook específico por instância (multi-projeto no mesmo gateway)
  router.get('/api/v1/instances/:instanceName/webhook', (req, res) => {
    const wh = manager.getInstanceWebhook(req.params.instanceName);
    res.json({
      instanceName: sanitizeInstanceName(req.params.instanceName),
      webhookUrl: wh.webhookUrl,
      hasSecret: Boolean(wh.webhookSecret),
      ignoreGroups: wh.ignoreGroups
    });
  });

  router.put('/api/v1/instances/:instanceName/webhook', (req, res, next) => {
    try {
      const { webhookUrl = '', webhookSecret = '', ignoreGroups } = req.body || {};
      const saved = manager.setInstanceWebhook(req.params.instanceName, {
        webhookUrl,
        webhookSecret,
        ignoreGroups
      });
      res.json({
        ok: true,
        instanceName: sanitizeInstanceName(req.params.instanceName),
        webhookUrl: saved.webhookUrl,
        hasSecret: Boolean(saved.webhookSecret),
        ignoreGroups: saved.ignoreGroups
      });
    } catch (err) {
      next(err);
    }
  });

  // Verificador de números no WhatsApp (até 50 por chamada)
  router.post('/api/v1/contacts/:instanceName/check', async (req, res, next) => {
    try {
      const numbers = req.body?.numbers ?? (req.body?.number ? [req.body.number] : []);
      if (!Array.isArray(numbers) || numbers.length === 0) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Informe number ou numbers (array de telefones).'
        });
        return;
      }

      const results = await manager.checkNumbers(req.params.instanceName, numbers);
      res.json({ ok: true, results });
    } catch (err) {
      next(err);
    }
  });

  // Desconectar e apagar credenciais da sessão
  router.delete(
    ['/api/v1/instances/:instanceName', '/instance/logout/:instanceName'],
    async (req, res, next) => {
      try {
        const result = await manager.logoutInstance(req.params.instanceName);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
