import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

/**
 * Hardening HTTP - aplicar antes de qualquer rota.
 *
 * PACT cobre:
 *  - Headers de seguranca (helmet)
 *  - CORS allow-list (CORS_ALLOWED_ORIGINS)
 *  - Rate limit por IP (anti-brute force)
 */

export function applySecurityHeaders(app) {
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'", // Loja front usa inline scripts hoje (legado)
          'https://sdk.mercadopago.com',
          'https://www.googletagmanager.com'
        ],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
        connectSrc: [
          "'self'",
          'https://api.hubapi.com',
          'https://api.mercadopago.com',
          'https://*.supabase.co'
        ],
        frameSrc: ["'self'", 'https://www.mercadopago.com'],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: env.IS_PRODUCTION ? [] : null
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: env.IS_PRODUCTION ? { maxAge: 31_536_000, includeSubDomains: true, preload: true } : false
  }));
}

export function applyCors(app) {
  const allowed = env.CORS_ALLOWED_ORIGINS;

  app.use(cors({
    origin: (origin, callback) => {
      // sem origin = same-origin / curl / server-side - permite
      if (!origin) return callback(null, true);
      if (!allowed.length) return callback(null, true); // dev
      if (allowed.includes(origin)) return callback(null, true);
      logger.warn({ origin }, '[cors] origem bloqueada');
      return callback(new Error('Origem nao autorizada por CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Session-Token', 'X-Api-Key', 'X-Idempotency-Key'],
    maxAge: 600
  }));
}

/** Rate limit geral - 120 req/min por IP. */
export const generalLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Muitas requisicoes. Tente novamente em alguns segundos.' }
});

/** Rate limit estrito para autenticacao - 10 req/min por IP. */
export const authLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Muitas tentativas. Aguarde 1 minuto.' }
});

/** Rate limit para reset de senha - 5 req/15min por IP. */
export const resetSenhaLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Muitas solicitacoes. Aguarde 15 minutos.' }
});

/** Rate limit para webhooks externos - mais permissivo mas ainda limitado. */
export const webhookLimiter = rateLimit({
  windowMs: 60_000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false
});
