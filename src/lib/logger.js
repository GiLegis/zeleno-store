import pino from 'pino';
import { env } from '../config/env.js';

/**
 * Logger estruturado com REDACAO DE PII (LGPD).
 *
 * Cola Rapida de Seguranca PACT:
 *   "Dado sensivel no log? - NAO pode. Mascarar CPF, senha, token antes de logar."
 *
 * Campos automaticamente redatados:
 *   - senha, password, token, accessToken, refreshToken, secret, apiKey, authorization
 *   - cpf, document, identification.number
 *   - cartao, card, cardNumber
 *
 * Nunca logue request.body completo de rotas que aceitam senha/CPF.
 * Use logger.child({ contactId, dealId }) para correlacionar sem PII.
 */

const REDACT_PATHS = [
  // Senhas e tokens
  '*.senha',
  '*.password',
  '*.token',
  '*.access_token',
  '*.accessToken',
  '*.refresh_token',
  '*.refreshToken',
  '*.secret',
  '*.api_key',
  '*.apiKey',
  '*.authorization',
  'req.headers.authorization',
  'req.headers["x-session-token"]',
  'req.headers["x-api-key"]',

  // Documentos
  '*.cpf',
  '*.cpf_',
  '*.documento',
  '*.identification.number',

  // Cartao
  '*.cardNumber',
  '*.card_number',
  '*.cvv',
  '*.security_code',

  // Bodies sensiveis
  'req.body.senha',
  'req.body.confirmarSenha',
  'req.body.novaSenha',
  'req.body.password',
  'req.body.cpf',
  'req.body.token'
];

export const logger = pino({
  level: env.LOG_LEVEL || 'info',
  base: { service: 'zeleno-store' },
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]'
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label })
  }
});

/** Mascara CPF preservando apenas os 3 ultimos digitos para auditoria. */
export function maskCpf(cpf) {
  const digits = String(cpf || '').replace(/\D/g, '');
  if (digits.length !== 11) return '[CPF_INVALIDO]';
  return `***.***.***-${digits.slice(-2)}`;
}

/** Mascara email preservando dominio para troubleshooting. */
export function maskEmail(email) {
  const value = String(email || '').trim();
  const at = value.indexOf('@');
  if (at <= 0) return '[EMAIL_INVALIDO]';
  const user = value.slice(0, at);
  const domain = value.slice(at);
  const visible = user.length <= 2 ? user[0] || '*' : `${user[0]}${user[user.length - 1]}`;
  return `${visible[0] || '*'}***${visible[1] || '*'}${domain}`;
}

/** Mascara telefone preservando DDD. */
export function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return '[TEL_INVALIDO]';
  return `${digits.slice(0, 4)}****${digits.slice(-2)}`;
}

export default logger;
