/**
 * Normalizadores de texto puros (sem efeito colateral).
 */

export function normalizeText(value) {
  return (value || '').toString().trim().toLowerCase();
}

export function normalizeCpf(value) {
  return String(value || '').replace(/\D/g, '');
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function normalizeProductName(value) {
  return normalizeText(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCouponCode(value) {
  return String(value || '').trim().toUpperCase();
}

export function uniqueStrings(values) {
  return [...new Set((values || []).filter(Boolean))];
}

export function readFirstValue(object, keys) {
  for (const key of keys) {
    if (object?.[key] !== undefined && object?.[key] !== null && String(object[key]).trim() !== '') {
      return object[key];
    }
  }
  return '';
}

export function splitFullName(nomeCompleto) {
  const parts = String(nomeCompleto || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstname: '', lastname: '' };
  if (parts.length === 1) return { firstname: parts[0], lastname: '' };
  return { firstname: parts[0], lastname: parts.slice(1).join(' ') };
}

export function formatCpfHubSpot(value) {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11) return '';
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

export function formatPhoneHubSpot(value) {
  let digits = normalizeCpf(value); // reutiliza extracao de digitos
  if (!digits) return '';
  if (digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
  return '';
}

export function parseGrams(value) {
  const text = String(value || '').replace(',', '.');
  const match = text.match(/(\d+(\.\d+)?)/);
  if (!match) return null;
  return Number(match[1]);
}

export function parseMoney(value) {
  if (typeof value === 'number') return value;
  const raw = String(value || '').trim();
  if (!raw) return null;
  const cleaned = raw
    .replace(/\s/g, '')
    .replace(/\./g, '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const number = Number(cleaned);
  return Number.isNaN(number) ? null : number;
}

export function parsePercent(value) {
  if (typeof value === 'number') return value;
  const raw = String(value || '').trim();
  if (!raw) return null;
  const cleaned = raw
    .replace(',', '.')
    .replace('%', '')
    .replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const number = Number(cleaned);
  return Number.isNaN(number) ? null : number;
}

export function extractImage(value) {
  if (!value) return '';
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.length > 0) {
      if (parsed[0]?.url) return parsed[0].url;
      if (typeof parsed[0] === 'string') return parsed[0];
    }
    if (parsed?.url) return parsed.url;
  } catch {
    if (typeof value === 'string' && value.startsWith('http')) return value;
  }
  return '';
}

export function hasValidImage(image) {
  const text = (image || '').toString().trim().toLowerCase();
  if (!text) return false;
  if (!text.startsWith('http')) return false;
  if (text.includes('via.placeholder.com')) return false;
  return true;
}

export function isActiveStatus(status) {
  const s = normalizeText(status);
  return s === 'ativo' || s === 'active';
}

export function isIgnoredLineItem(name) {
  const n = normalizeProductName(name);
  return (
    n.includes('frete') ||
    n.includes('sedex') ||
    n.includes('consulta') ||
    n.includes('desconto') ||
    n.includes('taxa')
  );
}
