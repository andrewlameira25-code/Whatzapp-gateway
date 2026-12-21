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
import { AuditStore } from './auditStore.js';
import {
  buildPhoneCandidates,
  normalizeDigits,
  resolveWhatsAppJid,
  sanitizeInstanceName
} from './phoneUtils.js';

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

function extractIncomingMessage(msg) {
  const m = msg?.message;
  if (!m) return null;

  const unwrapped =
    m.ephemeralMessage?.message ||
    m.viewOnceMessage?.message ||
    m.viewOnceMessageV2?.message ||
    m;

  let type = 'other';
  let text = '';

  if (typeof unwrapped.conversation === 'string') {
    type = 'text';
    text = unwrapped.conversation;
  } else if (unwrapped.extendedTextMessage?.text) {
    type = 'text';
    text = unwrapped.extendedTextMessage.text;
  } else if (unwrapped.imageMessage) {
    type = 'image';
    text = unwrapped.imageMessage.caption || '';
  } else if (unwrapped.documentMessage) {
    type = 'document';
    text = unwrapped.documentMessage.caption || unwrapped.documentMessage.fileName || '';
  } else if (unwrapped.audioMessage) {
    type = 'audio';
  } else if (unwrapped.videoMessage) {
    type = 'video';
    text = unwrapped.videoMessage.caption || '';
  } else if (unwrapped.buttonsResponseMessage?.selectedDisplayText) {
    type = 'text';
    text = unwrapped.buttonsResponseMessage.selectedDisplayText;
  } else if (unwrapped.listResponseMessage?.title) {
    type = 'text';
    text = unwrapped.listResponseMessage.title;
  } else {
    return null;
  }

  const remoteJid = String(msg.key?.remoteJid || '');
  const isGroup = remoteJid.endsWith('@g.us');
  const fromDigits = remoteJid.split('@')[0].split(':')[0];

  return {
    messageId: msg.key?.id || '',
    from: fromDigits,
    remoteJid,
    isGroup,
    pushName: msg.pushName || '',
    type,
    text: text.trim(),
    timestamp: msg.messageTimestamp
      ? new Date(Number(msg.messageTimestamp) * 1000).toISOString()
      : new Date().toISOString()
  };
}

export class InstanceManager {
  constructor({ auditStore } = {}) {
    this.instances = new Map();
    this.auditStore = auditStore || new AuditStore();
    fs.mkdirSync(config.sessionsDir, { recursive: true });
  }

  getSessionDir(instanceName) {
    return path.join(config.sessionsDir, sanitizeInstanceName(instanceName));
  }

  getInstanceConfigPath(instanceName) {
    return path.join(this.getSessionDir(instanceName), 'instance-config.json');
  }

  getInstanceWebhook(rawName) {
    const instanceName = sanitizeInstanceName(rawName);
    const cfgPath = this.getInstanceConfigPath(instanceName);
    try {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        return {
          webhookUrl: String(parsed.webhookUrl || '').trim(),
          webhookSecret: String(parsed.webhookSecret || '').trim(),
          ignoreGroups:
            typeof parsed.ignoreGroups === 'boolean'
              ? parsed.ignoreGroups
              : config.webhookIgnoreGroups
        };
      }
    } catch {
      // fallback para config global
    }
    return {
      webhookUrl: '',
      webhookSecret: '',
      ignoreGroups: config.webhookIgnoreGroups
    };
  }

  setInstanceWebhook(rawName, { webhookUrl = '', webhookSecret = '', ignoreGroups } = {}) {
    const instanceName = sanitizeInstanceName(rawName);
    if (!instanceName) {
      const err = new Error('instanceName inválido.');
      err.statusCode = 400;
      throw err;
    }

    const sessionDir = this.getSessionDir(instanceName);
    fs.mkdirSync(sessionDir, { recursive: true });
    const nextCfg = {
      webhookUrl: String(webhookUrl || '').trim(),
      webhookSecret: String(webhookSecret || '').trim(),
      ignoreGroups:
        typeof ignoreGroups === 'boolean' ? ignoreGroups : config.webhookIgnoreGroups
    };
    fs.writeFileSync(this.getInstanceConfigPath(instanceName), JSON.stringify(nextCfg, null, 2), 'utf8');
    return nextCfg;
  }

  emitInstanceWebhook(instanceName, event, payload) {
    const wh = this.getInstanceWebhook(instanceName);
    return dispatchWebhook(event, { instanceName, ...payload }, {
      urlOverride: wh.webhookUrl || undefined,
      secretOverride: wh.webhookUrl ? wh.webhookSecret : undefined,
      auditStore: this.auditStore
    });
  }

  listInstances() {
    return Array.from(this.instances.values()).map((i) => {
      const wh = this.getInstanceWebhook(i.instanceName);
      return {
        instanceName: i.instanceName,
        state: i.state,
        owner: i.owner,
        hasCustomWebhook: Boolean(wh.webhookUrl)
      };
    });
  }

  getInstanceState(rawName) {
    const instanceName = sanitizeInstanceName(rawName);
    const entry = this.instances.get(instanceName);
    const wh = this.getInstanceWebhook(instanceName);
    if (!entry) {
      return {
        instanceName,
        state: 'close',
        owner: undefined,
        hasCustomWebhook: Boolean(wh.webhookUrl)
      };
    }
    return {
      instanceName: entry.instanceName,
      state: entry.state,
      owner: entry.owner,
      hasCustomWebhook: Boolean(wh.webhookUrl)
    };
  }

  async startInstance(rawName, options = {}) {
    const instanceName = sanitizeInstanceName(rawName);
    if (!instanceName) {
      const err = new Error('instanceName inválido.');
      err.statusCode = 400;
      throw err;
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

    const whConfig = this.getInstanceWebhook(instanceName);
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
        jid === 'status@broadcast' ||
        jid.endsWith('@newsletter') ||
        (whConfig.ignoreGroups && jid.endsWith('@g.us'))
    });

    entry.sock = sock;
    sock.ev.on('creds.update', saveCreds);

    // Recebimento de mensagens (base para chatbots e automações via webhook)
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' || !Array.isArray(messages)) return;
      const currentWh = this.getInstanceWebhook(instanceName);
      const targetUrl = currentWh.webhookUrl || config.webhookUrl;
      if (!targetUrl) return;

      for (const msg of messages) {
        if (!msg || msg.key?.fromMe) continue;
        const remoteJid = String(msg.key?.remoteJid || '');
        if (!remoteJid || remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) {
          continue;
        }
        if (currentWh.ignoreGroups && remoteJid.endsWith('@g.us')) {
          continue;
        }

        const parsed = extractIncomingMessage(msg);
        if (!parsed) continue;

        void this.emitInstanceWebhook(instanceName, 'message.received', parsed);
      }
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        entry.state = 'connecting';
        try {
          entry.qrBase64 = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
        } catch {
          entry.qrBase64 = undefined;
        }
        void this.emitInstanceWebhook(instanceName, 'instance.qr', {});
        resolveReady();
      }

      if (connection === 'open') {
        entry.state = 'open';
        entry.qrBase64 = undefined;
        entry.pairingCode = undefined;
        const rawId = sock.user?.id || '';
        entry.owner = rawId.split(':')[0].split('@')[0] || undefined;
        console.log(`[Gateway] Instância conectada: ${instanceName} (${entry.owner || 'ok'})`);
        this.auditStore.record({
          instanceName,
          type: 'connection',
          to: entry.owner || '',
          status: 'sent',
          preview: `Instância conectada (${entry.owner || 'ok'})`
        });
        void this.emitInstanceWebhook(instanceName, 'instance.connected', { owner: entry.owner });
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
        void this.emitInstanceWebhook(instanceName, 'instance.disconnected', {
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
          this.auditStore.record({
            instanceName,
            type: 'connection',
            status: 'failed',
            preview: 'Sessão desconectada (loggedOut)',
            error: `DisconnectReason.loggedOut (${statusCode ?? 'n/a'})`
          });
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

  async sendText(rawName, rawNumber, text, { typingMs = 0, auditType = 'text' } = {}) {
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
      this.auditStore.record({
        instanceName,
        type: auditType,
        to: numberDigits,
        status: 'failed',
        preview: cleanText,
        error: err.message,
        retryPayload: { kind: 'text', number: numberDigits, text: cleanText }
      });
      throw err;
    }

    const resolvedJid = await resolveWhatsAppJid(entry.sock, numberDigits);
    if (!resolvedJid) {
      const err = new Error(`O número ${numberDigits} não foi encontrado no WhatsApp.`);
      err.statusCode = 404;
      this.auditStore.record({
        instanceName,
        type: auditType,
        to: numberDigits,
        status: 'failed',
        preview: cleanText,
        error: err.message,
        retryPayload: { kind: 'text', number: numberDigits, text: cleanText }
      });
      throw err;
    }

    try {
      const safeTypingMs = Math.min(8000, Math.max(0, Number(typingMs) || 0));
      const sent = await this.enqueueSend(entry, async () => {
        if (safeTypingMs > 0) {
          await entry.sock.sendPresenceUpdate('composing', resolvedJid).catch(() => undefined);
          await sleep(safeTypingMs);
          await entry.sock.sendPresenceUpdate('paused', resolvedJid).catch(() => undefined);
        }
        return entry.sock.sendMessage(resolvedJid, { text: cleanText });
      });

      const msgId = sent?.key?.id || `baileys_${Date.now()}`;
      this.auditStore.record({
        instanceName,
        type: auditType,
        to: numberDigits,
        status: 'sent',
        preview: cleanText,
        messageId: msgId
      });
      return { id: msgId, resolvedJid };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar texto.';
      this.auditStore.record({
        instanceName,
        type: auditType,
        to: numberDigits,
        status: 'failed',
        preview: cleanText,
        error: msg,
        retryPayload: { kind: 'text', number: numberDigits, text: cleanText }
      });
      throw err;
    }
  }

  async sendMedia(
    rawName,
    { number, mediaType = 'image', media, caption = '', fileName, mimetype }
  ) {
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
      this.auditStore.record({
        instanceName,
        type: `media:${mediaType}`,
        to: numberDigits,
        status: 'failed',
        preview: caption || fileName || `[${mediaType}]`,
        error: err.message
      });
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

    try {
      const sent = await this.enqueueSend(entry, () => entry.sock.sendMessage(resolvedJid, content));
      const msgId = sent?.key?.id || `baileys_${Date.now()}`;
      this.auditStore.record({
        instanceName,
        type: `media:${mediaType}`,
        to: numberDigits,
        status: 'sent',
        preview: caption || fileName || `[${mediaType}]`,
        messageId: msgId
      });
      return { id: msgId, resolvedJid };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar mídia.';
      this.auditStore.record({
        instanceName,
        type: `media:${mediaType}`,
        to: numberDigits,
        status: 'failed',
        preview: caption || fileName || `[${mediaType}]`,
        error: msg
      });
      throw err;
    }
  }

  async checkNumbers(rawName, numbers) {
    const instanceName = sanitizeInstanceName(rawName);
    const entry = this.instances.get(instanceName);
    if (!entry || entry.state !== 'open' || !entry.sock) {
      const err = new Error(`Instância "${instanceName}" não está conectada.`);
      err.statusCode = 409;
      throw err;
    }

    const list = Array.isArray(numbers) ? numbers.slice(0, 50) : [numbers];
    const results = [];

    for (const raw of list) {
      const candidates = buildPhoneCandidates(raw);
      if (!candidates.length) {
        results.push({ input: String(raw || ''), exists: false, jid: null });
        continue;
      }
      try {
        const res = await entry.sock.onWhatsApp(...candidates);
        const match = Array.isArray(res) ? res.find((r) => r?.exists && r?.jid) : null;
        results.push({
          input: String(raw),
          normalized: candidates[0],
          exists: Boolean(match?.exists),
          jid: match?.jid || null
        });
      } catch {
        results.push({
          input: String(raw),
          normalized: candidates[0],
          exists: false,
          jid: null
        });
      }
    }

    return results;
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

    void this.emitInstanceWebhook(instanceName, 'instance.disconnected', {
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
