import { Boom } from '@hapi/boom';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import QRCode from 'qrcode';
import { config } from '../config/env.js';
import { dispatchWebhook } from '../webhooks/webhookDispatcher.js';
import { normalizeDigits, resolveWhatsAppJid, sanitizeInstanceName } from './phoneUtils.js';

const logger = pino({ level: 'silent' });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseMediaBuffer(media) {
  if (typeof media !== 'string' || !media.trim()) {
    throw new Error('Campo media inválido (informe URL http(s) ou Data URI base64).');
  }
  const trimmed = media.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return { url: trimmed };
  }
  const base64Clean = trimmed.includes(',') ? trimmed.split(',')[1] : trimmed;
  return Buffer.from(base64Clean, 'base64');
}

export class InstanceManager {
  constructor() {
    this.instances = new Map();
    fs.mkdirSync(config.sessionsDir, { recursive: true });
  }

  getSessionDir(instanceName) {
    return path.join(config.sessionsDir, sanitizeInstanceName(instanceName));
  }

  listInstances() {
    return Array.from(this.instances.values()).map((i) => ({
      instanceName: i.instanceName,
      state: i.state,
      owner: i.owner
    }));
  }

  getInstanceState(rawName) {
    const instanceName = sanitizeInstanceName(rawName);
    const entry = this.instances.get(instanceName);
    if (!entry) {
      return { instanceName, state: 'close', owner: undefined };
    }
    return {
      instanceName: entry.instanceName,
      state: entry.state,
      owner: entry.owner
    };
  }

  async startInstance(rawName, options = {}) {
    const instanceName = sanitizeInstanceName(rawName);
    if (!instanceName) {
      throw new Error('instanceName inválido.');
    }

    const existing = this.instances.get(instanceName);
    if (existing && existing.state === 'open' && existing.sock) {
      return existing;
    }

    if (existing && existing.startingPromise && !options.pairingPhone) {
      await existing.startingPromise;
      return this.instances.get(instanceName);
    }

    const sessionDir = this.getSessionDir(instanceName);
    fs.mkdirSync(sessionDir, { recursive: true });

    const { state: authState, saveCreds } = await useMultiFileAuthState(sessionDir);
    const latestVersion = await fetchLatestBaileysVersion().catch(() => null);
    const version = latestVersion?.version;

    const entry = {
      instanceName,
      sock: null,
      state: 'connecting',
      qrBase64: undefined,
      pairingCode: undefined,
      owner: undefined,
      queue: Promise.resolve(),
      startingPromise: null,
      reconnectTimer: null
    };

    this.instances.set(instanceName, entry);

    let resolveReady;
    const readyPromise = new Promise((resolve) => {
      resolveReady = resolve;
    });
    entry.startingPromise = readyPromise;

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: authState.creds,
        keys: makeCacheableSignalKeyStore(authState.keys, logger)
      },
      logger,
      browser: Browsers.ubuntu(config.appBrandName),
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      shouldIgnoreJid: (jid) =>
        !jid ||
        jid.endsWith('@g.us') ||
        jid === 'status@broadcast' ||
        jid.endsWith('@newsletter')
    });

    entry.sock = sock;
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        entry.state = 'connecting';
        try {
          entry.qrBase64 = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        } catch {
          entry.qrBase64 = undefined;
        }
        void dispatchWebhook('instance.qr', { instanceName });
        resolveReady();
      }

      if (connection === 'open') {
        entry.state = 'open';
        entry.qrBase64 = undefined;
        entry.pairingCode = undefined;
        const rawId = sock.user?.id || '';
        entry.owner = rawId.split(':')[0].split('@')[0] || undefined;
        console.log(`[Gateway] Instância conectada: ${instanceName} (${entry.owner || 'ok'})`);
        void dispatchWebhook('instance.connected', { instanceName, owner: entry.owner });
        resolveReady();
      }

      if (connection === 'close') {
        const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        entry.state = 'close';
        entry.qrBase64 = undefined;
        entry.pairingCode = undefined;
        resolveReady();

        console.log(
          `[Gateway] Instância fechada: ${instanceName} (code=${statusCode ?? 'unknown'} reconnect=${shouldReconnect})`
        );
        void dispatchWebhook('instance.disconnected', {
          instanceName,
          statusCode: statusCode ?? null,
          willReconnect: shouldReconnect
        });

        if (shouldReconnect) {
          if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
          entry.reconnectTimer = setTimeout(() => {
            const current = this.instances.get(instanceName);
            if (current === entry) {
              this.startInstance(instanceName).catch((err) => {
                console.error(`[Gateway] Falha ao reconectar ${instanceName}:`, err.message);
              });
            }
          }, 4000);
        } else {
          fs.rmSync(sessionDir, { recursive: true, force: true });
          this.instances.delete(instanceName);
        }
      }
    });

    if (options.pairingPhone && !authState.creds.registered) {
      const cleanDigits = normalizeDigits(options.pairingPhone);
      if (cleanDigits.length >= 10) {
        await sleep(1800);
        try {
          const code = await sock.requestPairingCode(cleanDigits);
          entry.pairingCode = code;
          entry.state = 'connecting';
          resolveReady();
        } catch (err) {
          console.error(`[Gateway] Erro ao gerar pairingCode para ${instanceName}:`, err.message);
        }
      }
    }

    await Promise.race([readyPromise, sleep(12000)]);
    entry.startingPromise = null;

    return entry;
  }

  enqueueSend(entry, taskFn) {
    const run = entry.queue.then(async () => {
      const result = await taskFn();
      await sleep(config.sendDelayMs);
      return result;
    });
    entry.queue = run.catch(() => undefined);
    return run;
  }

  async sendText(rawName, rawNumber, text) {
    const instanceName = sanitizeInstanceName(rawName);
    const numberDigits = normalizeDigits(rawNumber);
    const cleanText = String(text || '').trim();

    if (!numberDigits || !cleanText) {
      const err = new Error('Informe number e text.');
      err.statusCode = 400;
      throw err;
    }

    const entry = this.instances.get(instanceName);
    if (!entry || entry.state !== 'open' || !entry.sock) {
      const err = new Error(`Instância "${instanceName}" não está conectada.`);
      err.statusCode = 409;
      throw err;
    }

    const resolvedJid = await resolveWhatsAppJid(entry.sock, numberDigits);
    if (!resolvedJid) {
      const err = new Error(`O número ${numberDigits} não foi encontrado no WhatsApp.`);
      err.statusCode = 404;
      throw err;
    }

    const sent = await this.enqueueSend(entry, () =>
      entry.sock.sendMessage(resolvedJid, { text: cleanText })
    );

    const msgId = sent?.key?.id || `baileys_${Date.now()}`;
    return { id: msgId, resolvedJid };
  }

  async sendMedia(rawName, { number, mediaType = 'image', media, caption = '', fileName, mimetype }) {
    const instanceName = sanitizeInstanceName(rawName);
    const numberDigits = normalizeDigits(number);

    if (!numberDigits || !media) {
      const err = new Error('Informe number e media (URL ou base64).');
      err.statusCode = 400;
      throw err;
    }

    const entry = this.instances.get(instanceName);
    if (!entry || entry.state !== 'open' || !entry.sock) {
      const err = new Error(`Instância "${instanceName}" não está conectada.`);
      err.statusCode = 409;
      throw err;
    }

    const resolvedJid = await resolveWhatsAppJid(entry.sock, numberDigits);
    if (!resolvedJid) {
      const err = new Error(`O número ${numberDigits} não foi encontrado no WhatsApp.`);
      err.statusCode = 404;
      throw err;
    }

    const source = parseMediaBuffer(media);
    let content;

    if (mediaType === 'document') {
      content = {
        document: source,
        mimetype: mimetype || 'application/pdf',
        fileName: fileName || 'documento.pdf',
        ...(caption ? { caption } : {})
      };
    } else if (mediaType === 'audio') {
      content = {
        audio: source,
        mimetype: mimetype || 'audio/mp4',
        ptt: true
      };
    } else {
      content = {
        image: source,
        ...(caption ? { caption } : {})
      };
    }

    const sent = await this.enqueueSend(entry, () => entry.sock.sendMessage(resolvedJid, content));
    const msgId = sent?.key?.id || `baileys_${Date.now()}`;
    return { id: msgId, resolvedJid };
  }

  async logoutInstance(rawName) {
    const instanceName = sanitizeInstanceName(rawName);
    const entry = this.instances.get(instanceName);

    try {
      if (entry?.reconnectTimer) clearTimeout(entry.reconnectTimer);
      if (entry?.sock) {
        await entry.sock.logout().catch(() => undefined);
        entry.sock.end(undefined);
      }
    } finally {
      this.instances.delete(instanceName);
      fs.rmSync(this.getSessionDir(instanceName), { recursive: true, force: true });
    }

    void dispatchWebhook('instance.disconnected', {
      instanceName,
      statusCode: DisconnectReason.loggedOut,
      willReconnect: false
    });

    return { status: 'logged_out', instanceName };
  }

  async restoreSavedSessions() {
    if (!fs.existsSync(config.sessionsDir)) return;
    const dirs = fs
      .readdirSync(config.sessionsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

    for (const name of dirs) {
      const credsPath = path.join(config.sessionsDir, name, 'creds.json');
      if (fs.existsSync(credsPath)) {
        console.log(`[Gateway] Restaurando sessão salva: ${name}`);
        this.startInstance(name).catch((err) => {
          console.error(`[Gateway] Erro ao restaurar ${name}:`, err.message);
        });
      }
    }
  }
}
