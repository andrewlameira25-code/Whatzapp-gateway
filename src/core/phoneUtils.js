/**
 * Utilitários de sanitização de instância, normalização de telefone (BR / Internacional)
 * e resolução de JID oficial via Baileys (`onWhatsApp`).
 */

export function sanitizeInstanceName(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function normalizeDigits(raw, defaultCountryCode = '55') {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (defaultCountryCode === '55' && (digits.length === 10 || digits.length === 11)) {
    return `55${digits}`;
  }
  return digits;
}

/**
 * Para números brasileiros (DDI 55), gera variações com e sem o 9º dígito,
 * pois contas antigas do WhatsApp ainda usam JID de 12 dígitos.
 */
export function buildPhoneCandidates(rawDigits) {
  const clean = normalizeDigits(rawDigits);
  if (!clean) return [];

  const candidates = new Set([clean]);

  // 55 + DDD (2) + 9 + 8 dígitos = 13 dígitos -> testa sem o 9º dígito
  if (clean.startsWith('55') && clean.length === 13 && clean[4] === '9') {
    candidates.add(`${clean.slice(0, 4)}${clean.slice(5)}`);
  }

  // 55 + DDD (2) + 8 dígitos = 12 dígitos -> testa com o 9º dígito
  if (clean.startsWith('55') && clean.length === 12) {
    candidates.add(`${clean.slice(0, 4)}9${clean.slice(4)}`);
  }

  return Array.from(candidates);
}

export async function resolveWhatsAppJid(sock, rawDigits) {
  const candidates = buildPhoneCandidates(rawDigits);
  if (!candidates.length) return null;

  try {
    const results = await sock.onWhatsApp(...candidates);
    const match = Array.isArray(results) ? results.find((r) => r?.exists && r?.jid) : null;
    if (match?.jid) return match.jid;
    return null;
  } catch (err) {
    console.warn(`[Gateway:WARN] Falha em onWhatsApp(${rawDigits}):`, err?.message || err);
    return `${candidates[0]}@s.whatsapp.net`;
  }
}
