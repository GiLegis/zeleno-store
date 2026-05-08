import { env } from '../config/env.js';
import { getSessionByToken, touchSession } from '../services/sessions.js';
import { logger } from '../lib/logger.js';

/**
 * Middleware que carrega sessao do header X-Session-Token e popula req.session.
 * Bloqueia se ausente / invalida / expirada.
 *
 * PACT: "Toda rota protegida verifica token". Filtro por user_id (contactId) eh
 * feito nas queries dos services usando req.session.contactId.
 */

export async function requireSession(req, res, next) {
  try {
    const token = req.headers['x-session-token'];
    if (!token) {
      return res.status(401).json({ success: false, message: 'Sessao invalida' });
    }

    const session = await getSessionByToken(token);
    if (!session) {
      return res.status(401).json({ success: false, message: 'Sessao invalida ou expirada' });
    }

    // Renova TTL a cada request autenticado (sliding window)
    touchSession(token).catch((err) =>
      logger.warn({ err: err.message }, '[auth] falha ao renovar sessao')
    );

    req.session = session;
    req.sessionToken = token;
    next();
  } catch (err) {
    logger.error({ err: err.message }, '[auth] erro ao validar sessao');
    res.status(500).json({ success: false, message: 'Erro de autenticacao' });
  }
}

/** Versao que NAO bloqueia - injeta sessao se houver, segue se nao. */
export async function optionalSession(req, res, next) {
  try {
    const token = req.headers['x-session-token'];
    if (!token) return next();
    const session = await getSessionByToken(token);
    if (session) {
      req.session = session;
      req.sessionToken = token;
    }
  } catch (err) {
    logger.warn({ err: err.message }, '[auth] sessao opcional falhou');
  }
  next();
}

/** Auth simples por API key compartilhada com n8n. */
export function requireN8nAuth(req, res, next) {
  const key = req.headers['x-api-key'];
  if (!env.N8N_API_KEY || key !== env.N8N_API_KEY) {
    return res.status(401).json({ success: false, message: 'Nao autorizado' });
  }
  next();
}
