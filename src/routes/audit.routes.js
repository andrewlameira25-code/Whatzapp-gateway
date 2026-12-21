import { Router } from 'express';

export function createAuditRouter(manager) {
  const router = Router();

  router.get('/api/v1/audit', (req, res) => {
    const { instanceName, status, type, limit } = req.query;
    const data = manager.auditStore.query({
      instanceName: typeof instanceName === 'string' ? instanceName : undefined,
      status: typeof status === 'string' ? status : undefined,
      type: typeof type === 'string' ? type : undefined,
      limit: limit ? Number(limit) : 50
    });
    res.json(data);
  });

  router.get('/api/v1/audit/export.csv', (req, res) => {
    const { instanceName, status, type } = req.query;
    const csv = manager.auditStore.toCsv({
      instanceName: typeof instanceName === 'string' ? instanceName : undefined,
      status: typeof status === 'string' ? status : undefined,
      type: typeof type === 'string' ? type : undefined
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="whatzapp-gateway-audit.csv"');
    res.send(csv);
  });

  router.post('/api/v1/audit/:id/retry', async (req, res, next) => {
    try {
      const entry = manager.auditStore.findById(req.params.id);
      if (!entry) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Registro de auditoria não encontrado.' });
        return;
      }

      if (!entry.retryPayload || entry.retryPayload.kind !== 'text') {
        res.status(400).json({
          error: 'NOT_RETRYABLE',
          message: 'Este registro não possui payload de texto reenviável.'
        });
        return;
      }

      const sent = await manager.sendText(
        entry.instanceName,
        entry.retryPayload.number,
        entry.retryPayload.text,
        { auditType: 'retry' }
      );
      res.json({ ok: true, id: sent.id, resolvedJid: sent.resolvedJid });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
