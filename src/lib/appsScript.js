import { env } from '../config/env.js';
import { logger } from './logger.js';

/**
 * Wrapper de Google Apps Script (planilha de cupons / docs).
 * Inclui timeout para evitar lock-up.
 */

const DEFAULT_TIMEOUT_MS = 20_000;

export async function appsScriptRequest(payload, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (!env.APPS_SCRIPT_URL) {
    throw new Error('APPS_SCRIPT_URL nao configurado');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(env.APPS_SCRIPT_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Apps Script nao retornou JSON: ${text.slice(0, 300)}`);
    }

    if (!response.ok) {
      throw new Error(data?.message || 'Erro Apps Script');
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      logger.warn({ timeoutMs }, '[apps-script] timeout');
      throw new Error('Apps Script timeout');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
