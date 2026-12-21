import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from '../config/env.js';

/**
 * Auditoria leve em arquivo JSON Lines (`logs/audit.jsonl`) com cache em memória
 * e rotação automática para manter o consumo de disco e RAM mínimos.
 */
export class AuditStore {
  constructor(logsDir = config.logsDir, maxEntries = config.auditMaxEntries) {
    this.logsDir = logsDir;
    this.maxEntries = maxEntries;
    this.filePath = path.join(this.logsDir, 'audit.jsonl');
    this.entries = [];
    this.load();
  }

  load() {
    try {
      fs.mkdirSync(this.logsDir, { recursive: true });
      if (!fs.existsSync(this.filePath)) return;
      const lines = fs
        .readFileSync(this.filePath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean);
      this.entries = lines
        .slice(-this.maxEntries)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      this.entries = [];
    }
  }

  record(item) {
    const entry = {
      id: `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      instanceName: item.instanceName || 'system',
      type: item.type || 'text',
      to: item.to || '',
      status: item.status || 'sent',
      preview: String(item.preview || '').slice(0, 500),
      messageId: item.messageId || undefined,
      error: item.error || undefined,
      retryPayload: item.retryPayload || undefined
    };

    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
      this.rewriteFile();
    } else {
      try {
        fs.mkdirSync(this.logsDir, { recursive: true });
        fs.appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8');
      } catch {
        // fail-safe: auditoria nunca derruba o fluxo principal
      }
    }

    return entry;
  }

  rewriteFile() {
    try {
      fs.mkdirSync(this.logsDir, { recursive: true });
      const content = this.entries.map((e) => JSON.stringify(e)).join('\n') + (this.entries.length ? '\n' : '');
      fs.writeFileSync(this.filePath, content, 'utf8');
    } catch {
      // fail-safe
    }
  }

  query({ instanceName, status, type, limit = 50 } = {}) {
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    const filtered = this.entries
      .filter((e) => {
        if (instanceName && e.instanceName !== instanceName) return false;
        if (status && e.status !== status) return false;
        if (type && e.type !== type) return false;
        return true;
      })
      .slice(-safeLimit)
      .reverse();

    const last24h = Date.now() - 24 * 60 * 60 * 1000;
    let sent24h = 0;
    let failed24h = 0;
    for (const e of this.entries) {
      if (new Date(e.timestamp).getTime() >= last24h) {
        if (e.status === 'sent') sent24h += 1;
        else if (e.status === 'failed') failed24h += 1;
      }
    }

    return {
      kpis: { totalStored: this.entries.length, sent24h, failed24h },
      logs: filtered
    };
  }

  findById(id) {
    return this.entries.find((e) => e.id === id) || null;
  }

  toCsv(filters = {}) {
    const { logs } = this.query({ ...filters, limit: 200 });
    const header = ['id', 'timestamp', 'instanceName', 'type', 'to', 'status', 'preview', 'error'];
    const escape = (val) => `"${String(val ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const rows = logs.map((l) => header.map((k) => escape(l[k])).join(','));
    return [header.join(','), ...rows].join('\n');
  }
}
