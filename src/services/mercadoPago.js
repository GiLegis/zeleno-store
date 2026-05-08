import { env } from '../config/env.js';
import { MERCADO_PAGO_API_URL } from '../config/constants.js';
import { hmacSha256, safeCompare, generateIdempotencyKey } from '../lib/crypto.js';
import { supabase } from '../lib/supabase.js';
import { logger } from '../lib/logger.js';

const TIMEOUT_MS = 15_000;

async function mpRequest(path, options = {}) {
  if (!env.MERCADO_PAGO_ACCESS_TOKEN) {
    const err = new Error('MERCADO_PAGO_ACCESS_TOKEN nao configurado');
    err.statusCode = 503;
    throw err;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${MERCADO_PAGO_API_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.MERCADO_PAGO_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });
    const data = await response.json();
    if (!response.ok) {
      const err = new Error(data?.message || `MP ${response.status}`);
      err.statusCode = response.status;
      err.body = data;
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('Mercado Pago timeout');
      e.statusCode = 504;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function getPayment(paymentId) {
  return mpRequest(`/v1/payments/${encodeURIComponent(paymentId)}`);
}

export function createPayment(paymentBody) {
  const idempotencyKey = generateIdempotencyKey();
  return mpRequest('/v1/payments', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': idempotencyKey },
    body: JSON.stringify(paymentBody)
  });
}

/**
 * Validacao de assinatura do webhook do Mercado Pago.
 *
 * O MP envia header `x-signature` no formato:
 *   ts=<timestamp>,v1=<hash>
 * onde hash = HMAC-SHA256(secret, "id:<dataId>;request-id:<requestId>;ts:<ts>;")
 *
 * Sem assinatura valida o webhook eh REJEITADO (PACT: "HMAC validation").
 * Em ambiente DEV (sem secret configurado), a validacao loga warning mas permite,
 * pra facilitar testes locais. Em PROD, secret eh obrigatorio.
 */
export function validateWebhookSignature(req) {
  if (!env.MERCADO_PAGO_WEBHOOK_SECRET) {
    if (env.IS_PRODUCTION) {
      return { valid: false, reason: 'MERCADO_PAGO_WEBHOOK_SECRET nao configurado em prod' };
    }
    logger.warn('[mp-webhook] secret ausente - validacao desabilitada (dev only)');
    return { valid: true, dev: true };
  }

  const signatureHeader = String(req.headers['x-signature'] || '');
  const requestId = String(req.headers['x-request-id'] || '');
  if (!signatureHeader) {
    return { valid: false, reason: 'header x-signature ausente' };
  }

  const parts = signatureHeader.split(',').reduce((acc, part) => {
    const [k, v] = part.split('=').map((s) => s.trim());
    if (k && v) acc[k] = v;
    return acc;
  }, {});

  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return { valid: false, reason: 'formato x-signature invalido' };

  // dataId vem em ?data.id=... na URL ou em body.data.id
  const dataId = String(
    req.query?.['data.id'] ||
    req.body?.data?.id ||
    ''
  );
  if (!dataId) return { valid: false, reason: 'data.id ausente' };

  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const expected = hmacSha256(env.MERCADO_PAGO_WEBHOOK_SECRET, manifest);

  if (!safeCompare(expected, v1)) {
    return { valid: false, reason: 'assinatura nao confere' };
  }
  return { valid: true };
}

/**
 * Idempotencia: registra/verifica processamento previo do payment.id.
 * Retorna { isNew: boolean, eventRow }.
 */
export async function registerWebhookEvent({
  externalId,
  payload,
  signatureOk
}) {
  const client = supabase();
  if (!client) return { isNew: true, eventRow: null };

  // Insert com ON CONFLICT DO NOTHING simulado via upsert
  const { data: existing } = await client
    .from('webhook_events')
    .select('*')
    .eq('source', 'mercadopago')
    .eq('external_id', String(externalId))
    .maybeSingle();

  if (existing) {
    return { isNew: false, eventRow: existing };
  }

  const { data, error } = await client.from('webhook_events').insert({
    source: 'mercadopago',
    event_type: 'payment',
    external_id: String(externalId),
    signature_ok: !!signatureOk,
    // truncar payload pra evitar bloat. NUNCA salvamos card_number completo
    // (o MP ja redige, mas filtramos novamente como defesa em profundidade).
    payload: redactMpPayload(payload),
    status: 'received'
  }).select().maybeSingle();

  if (error) {
    logger.warn({ err: error.message }, '[webhook-events] insert falhou');
    return { isNew: true, eventRow: null };
  }
  return { isNew: true, eventRow: data };
}

export async function markWebhookProcessed(eventId, result) {
  const client = supabase();
  if (!client || !eventId) return;
  await client.from('webhook_events').update({
    status: 'processed',
    result,
    processed_at: new Date().toISOString()
  }).eq('id', eventId);
}

export async function markWebhookFailed(eventId, errorMessage) {
  const client = supabase();
  if (!client || !eventId) return;
  await client.from('webhook_events').update({
    status: 'failed',
    error_message: String(errorMessage).slice(0, 500),
    processed_at: new Date().toISOString()
  }).eq('id', eventId);
}

function redactMpPayload(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const safe = JSON.parse(JSON.stringify(payload));
  // Heuristica: campos que possam ter dado de cartao
  const drop = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const k of Object.keys(obj)) {
      if (/card_number|cvv|security_code|ccv|number/i.test(k)) {
        obj[k] = '[REDACTED]';
      } else if (typeof obj[k] === 'object') {
        drop(obj[k]);
      }
    }
  };
  drop(safe);
  return safe;
}
