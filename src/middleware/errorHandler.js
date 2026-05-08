import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';

/**
 * Error handler global. Mantem mensagens externas genericas
 * (nao expor stack/path/SQL para usuario final).
 *
 * PACT: "Tratamento de erro (try/catch) em toda chamada externa".
 */

// 404 para rotas API nao encontradas (deve vir DEPOIS de todas as rotas)
export function notFoundHandler(req, res) {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'Rota API nao encontrada' });
  }
  // SPA fallback eh tratado em server.js
  res.status(404).end();
}

export function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || err.status || 500;

  logger.error({
    err: err.message,
    stack: env.IS_PRODUCTION ? undefined : err.stack,
    statusCode,
    path: req.path,
    method: req.method
  }, 'unhandled error');

  // 4xx: pode mostrar mensagem original
  if (statusCode >= 400 && statusCode < 500) {
    return res.status(statusCode).json({
      success: false,
      message: err.message || 'Requisicao invalida',
      ...(err.code ? { code: err.code } : {})
    });
  }

  // 5xx: NUNCA expor mensagem interna
  return res.status(500).json({
    success: false,
    message: 'Erro interno. Tente novamente em instantes.'
  });
}
