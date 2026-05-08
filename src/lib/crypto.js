import crypto from 'crypto';
import { env } from '../config/env.js';

/**
 * HMAC-SHA256 com PASSWORD_SECRET para senhas e tokens de reset.
 * Nao eh bcrypt (legado da v1 da loja) mas a chave fica no Secret Manager,
 * e a comparacao em verificarSenha eh constant-time via timingSafeEqual.
 *
 * Migracao para bcrypt/argon2 fica como TODO de proxima sprint.
 */

export function hashPassword(password) {
  return crypto
    .createHmac('sha256', env.PASSWORD_SECRET)
    .update(String(password || ''))
    .digest('hex');
}

export function verifyPassword(password, hashSalvo) {
  if (!password || !hashSalvo) return false;
  const hashTentativa = hashPassword(password);
  try {
    const a = Buffer.from(hashTentativa, 'hex');
    const b = Buffer.from(String(hashSalvo), 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function generateResetToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashResetToken(token) {
  return crypto
    .createHmac('sha256', env.PASSWORD_SECRET)
    .update(String(token))
    .digest('hex');
}

export function generateSessionToken() {
  return crypto.randomUUID();
}

export function generateIdempotencyKey() {
  return crypto.randomUUID();
}

/** HMAC-SHA256 generico, usado em validacao de webhooks. */
export function hmacSha256(secret, payload) {
  return crypto
    .createHmac('sha256', secret)
    .update(typeof payload === 'string' ? payload : JSON.stringify(payload))
    .digest('hex');
}

/** Comparacao constant-time de assinaturas. */
export function safeCompare(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
