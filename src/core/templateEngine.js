/**
 * Motor simples de variáveis de template e utilitários anti-ban (janela comercial e delay humano).
 */

export function renderTemplate(template, vars = {}) {
  let output = String(template || '');
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined || value === null) continue;
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    output = output.replace(new RegExp(`\\{${escapedKey}\\}`, 'gi'), String(value));
  }
  return output;
}

export function isWithinBusinessHours(
  date = new Date(),
  { timeZone = 'America/Belem', startHour = 8, endHour = 20 } = {}
) {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false
  }).format(date);
  const hour = Number(hourStr);
  return hour >= startHour && hour < endHour;
}

export function randomHumanDelayMs(minMs = 4000, maxMs = 7000) {
  const safeMin = Math.max(500, Number(minMs) || 4000);
  const safeMax = Math.max(safeMin, Number(maxMs) || 7000);
  return Math.floor(Math.random() * (safeMax - safeMin + 1)) + safeMin;
}
