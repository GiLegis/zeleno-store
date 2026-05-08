import crypto from 'crypto';
import { supabase, requireSupabase } from '../lib/supabase.js';
import { logger } from '../lib/logger.js';
import { generateSessionToken } from '../lib/crypto.js';
import { SESSION_TTL_MIN } from '../config/constants.js';

/**
 * Sessoes persistidas em Supabase (substitui o Map em memoria).
 *
 * Importante:
 *  - Token eh gerado server-side (UUID v4) e devolvido ao cliente apenas no login.
 *  - TTL: SESSION_TTL_MIN (8h por padrao). Cada request renova last_seen_at e expires_at.
 *  - Payload eh um cache de dados nao-sensiveis (wallet, allowedLineItems, dealHistory).
 *    NUNCA armazenar senha, CPF ou cartao em payload.
 */

function expiresFromNow(minutes = SESSION_TTL_MIN) {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

function emailHash(email) {
  return crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex');
}

export async function createSession({
  email,
  contactId,
  contactName,
  hubspotOwnerId,
  payload = {},
  ipAddress,
  userAgent
}) {
  const client = requireSupabase();
  const token = generateSessionToken();
  const expires_at = expiresFromNow();

  const safePayload = sanitizePayload(payload);

  const { error } = await client.from('sessions').insert({
    token,
    email,
    contact_id: contactId,
    contact_name: contactName || '',
    hubspot_owner_id: hubspotOwnerId || '',
    payload: safePayload,
    expires_at,
    ip_address: ipAddress || null,
    user_agent: userAgent || null
  });

  if (error) {
    logger.error({ err: error.message }, '[sessions] erro ao criar');
    throw new Error('Falha ao criar sessao');
  }

  // log de auditoria LGPD
  client.from('audit_log').insert({
    event_type: 'login_ok',
    contact_id: contactId,
    email_hash: emailHash(email),
    session_id: token,
    ip_address: ipAddress || null,
    user_agent: userAgent || null
  }).then(() => {}).then(null, (err) =>
    logger.warn({ err: err.message }, '[audit] falha ao registrar login_ok')
  );

  return { token, expires_at };
}

export async function getSessionByToken(token) {
  if (!token || typeof token !== 'string') return null;

  // Validacao basica de UUID antes de query (evita string lixo no DB)
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;

  const client = supabase();
  if (!client) return null;

  const { data, error } = await client
    .from('sessions')
    .select('*')
    .eq('token', token)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  if (error) {
    logger.warn({ err: error.message }, '[sessions] erro ao buscar');
    return null;
  }
  if (!data) return null;

  // Restaura no formato esperado pelas rotas legadas
  return {
    email: data.email,
    contactId: data.contact_id,
    contactName: data.contact_name,
    hubspotOwnerId: data.hubspot_owner_id,
    ...(data.payload || {})
  };
}

export async function touchSession(token) {
  const client = supabase();
  if (!client) return;
  await client
    .from('sessions')
    .update({
      last_seen_at: new Date().toISOString(),
      expires_at: expiresFromNow()
    })
    .eq('token', token);
}

export async function updateSessionPayload(token, partialPayload) {
  const client = supabase();
  if (!client) return;
  // merge nao trivial: pegar payload atual e fazer merge
  const { data: current } = await client.from('sessions').select('payload').eq('token', token).maybeSingle();
  const merged = { ...(current?.payload || {}), ...sanitizePayload(partialPayload) };
  await client.from('sessions').update({ payload: merged }).eq('token', token);
}

export async function destroySession(token) {
  const client = supabase();
  if (!client) return;
  await client.from('sessions').delete().eq('token', token);
}

/**
 * Garante que campos sensiveis NUNCA sao salvos em payload.
 * Defesa contra desenvolvedor distraido.
 */
function sanitizePayload(payload) {
  const safe = { ...(payload || {}) };
  delete safe.senha;
  delete safe.password;
  delete safe.cpf;
  delete safe.cpf_;
  delete safe.documento;
  delete safe.token;
  delete safe.access_token;
  delete safe.refresh_token;
  return safe;
}

export async function cleanupExpired() {
  const client = supabase();
  if (!client) return 0;
  const { error } = await client.rpc('cleanup_expired_sessions');
  if (error) {
    logger.warn({ err: error.message }, '[sessions] cleanup falhou');
    return 0;
  }
  return 1;
}
