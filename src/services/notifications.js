import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

const DEFAULT_TIMEOUT_MS = 8_000;

/**
 * Notifica n8n de eventos da loja. Falhas sao loggadas mas nunca propagam pro request.
 */
export async function notifyN8n(tipo, dados = {}) {
  if (!env.N8N_WEBHOOK_URL) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    await fetch(env.N8N_WEBHOOK_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tipo,
        origem: 'zeleno-store',
        timestamp: new Date().toISOString(),
        ...dados
      })
    });
  } catch (err) {
    logger.warn({ tipo, err: err.message }, '[n8n] notify falhou');
  } finally {
    clearTimeout(timer);
  }
}

export async function enviarEmailResetSenha(email, link) {
  const url = env.N8N_RESET_PASSWORD_WEBHOOK_URL;
  if (!url) {
    logger.info({ link }, '[reset-senha] N8N_RESET_PASSWORD_WEBHOOK_URL nao configurado');
    return true;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tipo: 'password.reset.requested',
        origem: 'zeleno-store',
        email,
        link,
        expira_em_minutos: 60,
        timestamp: new Date().toISOString()
      })
    });
    return true;
  } catch (err) {
    logger.error({ err: err.message }, '[reset-senha] envio falhou');
    return false;
  } finally {
    clearTimeout(timer);
  }
}
