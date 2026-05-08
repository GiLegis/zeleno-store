import dotenv from 'dotenv';

dotenv.config();

/**
 * Validacao de variaveis de ambiente na inicializacao.
 * PACT (Construcao): "ZERO credencial hardcoded - tudo em .env ou Secrets".
 *
 * Variaveis OBRIGATORIAS provocam crash no boot caso ausentes.
 * Variaveis OPCIONAIS sao logadas como warning quando faltam.
 */

const REQUIRED = [
  'HUBSPOT_TOKEN',
  'PASSWORD_SECRET',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY'
];

const OPTIONAL_WITH_FALLBACK = {
  PORT: '3000',
  NODE_ENV: 'development',
  APPS_SCRIPT_URL: '',
  APPS_SCRIPT_SYNC_SECRET: '',
  WHATSAPP_NUMBER: '',
  N8N_WEBHOOK_URL: '',
  N8N_RESET_PASSWORD_WEBHOOK_URL: '',
  N8N_API_KEY: '',
  MERCADO_PAGO_ACCESS_TOKEN: '',
  MERCADO_PAGO_PUBLIC_KEY: '',
  MERCADO_PAGO_WEBHOOK_SECRET: '',
  FRONTEND_URL: 'https://loja-zeleno-front.vercel.app',
  CORS_ALLOWED_ORIGINS: '',
  LOG_LEVEL: 'info',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '120',
  HUBSPOT_TIMEOUT_MS: '15000',
  HUBSPOT_MAX_RETRIES: '2'
};

function loadEnv() {
  const missing = REQUIRED.filter((key) => !process.env[key] || !String(process.env[key]).trim());

  if (missing.length > 0) {
    // Em prod isso para o boot. Em dev permite continuar com warning para nao bloquear desenvolvimento offline de partes que nao dependem.
    const message = `[env] Variaveis OBRIGATORIAS ausentes: ${missing.join(', ')}`;

    if (process.env.NODE_ENV === 'production') {
      throw new Error(message);
    }

    // eslint-disable-next-line no-console
    console.warn(`${message}. Funcionalidades dependentes vao falhar em runtime.`);
  }

  const env = {};

  REQUIRED.forEach((key) => {
    env[key] = process.env[key] || '';
  });

  Object.entries(OPTIONAL_WITH_FALLBACK).forEach(([key, fallback]) => {
    env[key] = process.env[key] || fallback;
  });

  // Derivados
  env.IS_PRODUCTION = env.NODE_ENV === 'production';
  env.PORT = Number(env.PORT) || 3000;
  env.RATE_LIMIT_WINDOW_MS = Number(env.RATE_LIMIT_WINDOW_MS) || 60_000;
  env.RATE_LIMIT_MAX = Number(env.RATE_LIMIT_MAX) || 120;
  env.HUBSPOT_TIMEOUT_MS = Number(env.HUBSPOT_TIMEOUT_MS) || 15_000;
  env.HUBSPOT_MAX_RETRIES = Number(env.HUBSPOT_MAX_RETRIES) || 2;
  env.WHATSAPP_NUMBER = String(env.WHATSAPP_NUMBER || '').replace(/\D/g, '');

  // Lista de origens autorizadas pro CORS. Vazio = permite tudo (dev).
  env.CORS_ALLOWED_ORIGINS = String(env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return Object.freeze(env);
}

export const env = loadEnv();

export default env;
