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
      brand: config.appBrandName,
      engine: 'baileys-v7-modular',
      startedAt: startedAtIso,
      uptimeSeconds: Math.floor(process.uptime()),
      instancesCount: list.length,
      connectedCount,
      instances: list
    });
  });

  return router;
}
