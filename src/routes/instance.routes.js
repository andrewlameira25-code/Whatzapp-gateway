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
