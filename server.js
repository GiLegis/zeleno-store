/**
 * Zeleno Store - entry point
 *
 * Estrutura:
 *  - src/config       Config e constantes
 *  - src/lib          Utilitarios (logger, supabase, hubspot, crypto, validators...)
 *  - src/middleware   Auth, security, validacao, error handler
 *  - src/services     Logica de negocio (sessions, carts, contacts, deals...)
 *  - src/routes       Rotas Express agrupadas por contexto
 *  - src/db/migrations Migrations Supabase (rodar manualmente)
 *
 * Decisoes arquiteturais:
 *  - Sessions e Carts em Supabase (antes era Map em memoria - perdia em restart e
 *    nao funcionava em serverless multi-instance).
 *  - Mercado Pago webhook NAO chama Core direto. Move o deal HubSpot para
 *    PAGAMENTO_REALIZADO; o Core (Cloud Function existente) escuta esse stage.
 *  - LGPD: logger redige PII automaticamente, audit_log registra eventos.
 *  - Boot valida variaveis obrigatorias (env.js).
 */

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import pinoHttp from 'pino-http';

import { env } from './src/config/env.js';
import { JSON_BODY_LIMIT, URLENCODED_BODY_LIMIT } from './src/config/constants.js';
import { logger } from './src/lib/logger.js';

import {
  applySecurityHeaders,
  applyCors,
  generalLimiter
} from './src/middleware/security.js';
import { errorHandler, notFoundHandler } from './src/middleware/errorHandler.js';

import authRoutes from './src/routes/auth.routes.js';
import produtosRoutes from './src/routes/produtos.routes.js';
import carrinhoRoutes from './src/routes/carrinho.routes.js';
import mercadoPagoRoutes from './src/routes/mercadoPago.routes.js';
import documentosRoutes from './src/routes/documentos.routes.js';
import n8nRoutes from './src/routes/n8n.routes.js';
import healthRoutes from './src/routes/health.routes.js';

import { cleanupExpired as cleanupSessions } from './src/services/sessions.js';
import { cleanupExpired as cleanupCarts } from './src/services/carts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// === Trust proxy: necessario pra rate-limit funcionar atras de Vercel/proxies ===
app.set('trust proxy', 1);

// === Security headers + CORS ===
applySecurityHeaders(app);
applyCors(app);

// === Logging HTTP (sem PII) ===
app.use(pinoHttp({
  logger,
  serializers: {
    req: (req) => ({ method: req.method, url: req.url, id: req.id }),
    res: (res) => ({ statusCode: res.statusCode })
  },
  customLogLevel: (req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  }
}));

// === Body parsers (limites estritos) ===
app.use(express.json({ limit: JSON_BODY_LIMIT }));
app.use(express.urlencoded({ limit: URLENCODED_BODY_LIMIT, extended: true }));

// === Static & SPA ===
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

// Rate limit geral em rotas API (nao em static)
app.use('/api', generalLimiter);

// === Rotas ===
app.use(healthRoutes);
app.use(authRoutes);
app.use(produtosRoutes);
app.use(carrinhoRoutes);
app.use(mercadoPagoRoutes);
app.use(documentosRoutes);
app.use(n8nRoutes);

// SPA fallback (DEPOIS de todas as rotas)
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 404 / erro
app.use(notFoundHandler);
app.use(errorHandler);

// === Cleanup periodico (sessoes/carts expirados) ===
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000; // 15min
let cleanupTimer = null;

function startCleanupJob() {
  if (cleanupTimer || env.NODE_ENV === 'test') return;
  cleanupTimer = setInterval(async () => {
    try {
      await cleanupSessions();
      await cleanupCarts();
    } catch (err) {
      logger.warn({ err: err.message }, '[cleanup] falhou');
    }
  }, CLEANUP_INTERVAL_MS);
  cleanupTimer.unref?.();
}

if (env.NODE_ENV !== 'production') {
  app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Zeleno Store rodando');
    startCleanupJob();
  });
} else {
  // Em prod (Vercel serverless) o handler default ja eh o app exportado.
  // Cleanup nao roda em serverless por nao haver processo persistente -
  // usar Supabase pg_cron ou cron job externo. Funcoes RPC ja estao prontas.
}

export default app;
