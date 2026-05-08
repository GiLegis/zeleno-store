import { env } from '../config/env.js';
import { HUBSPOT_BASE_URL } from '../config/constants.js';
import { logger } from './logger.js';

/**
 * Wrapper HTTP do HubSpot com:
 *  - timeout (PACT: "Timeout configurado em toda chamada HTTP")
 *  - retry com backoff exponencial em 429 e 5xx (PACT: "Rate limit -> retry com backoff")
 *  - error mapping (4xx vs 5xx)
 *  - logs sem PII (token nunca eh logado)
 */

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function hubspotRequest(path, options = {}) {
  if (!env.HUBSPOT_TOKEN) {
    const err = new Error('HUBSPOT_TOKEN nao configurado');
    err.statusCode = 503;
    throw err;
  }

  const maxRetries = options.maxRetries ?? env.HUBSPOT_MAX_RETRIES;
  const timeoutMs = options.timeoutMs ?? env.HUBSPOT_TIMEOUT_MS;

  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${HUBSPOT_BASE_URL}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${env.HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json',
          ...(options.headers || {})
        }
      });

      clearTimeout(timer);

      const text = await response.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text.slice(0, 500) };
      }

      if (response.ok) return data;

      if (RETRYABLE_STATUS.has(response.status) && attempt < maxRetries) {
        const backoff = 300 * Math.pow(2, attempt) + Math.random() * 200;
        logger.warn({ path, status: response.status, attempt, backoffMs: backoff }, '[hubspot] retry');
        await sleep(backoff);
        continue;
      }

      const error = new Error(`HubSpot ${response.status}`);
      error.statusCode = response.status;
      error.body = data;
      error.path = path;
      throw error;
    } catch (err) {
      clearTimeout(timer);

      if (err.name === 'AbortError') {
        const timeout = new Error(`HubSpot timeout (${timeoutMs}ms) em ${path}`);
        timeout.statusCode = 504;
        if (attempt < maxRetries) {
          logger.warn({ path, attempt }, '[hubspot] timeout - retry');
          await sleep(500 * (attempt + 1));
          lastError = timeout;
          continue;
        }
        throw timeout;
      }

      if (err.statusCode && err.statusCode < 500 && err.statusCode !== 429) {
        // 4xx do HubSpot - nao retry
        throw err;
      }

      lastError = err;

      if (attempt < maxRetries) {
        await sleep(500 * (attempt + 1));
        continue;
      }

      throw err;
    }
  }

  throw lastError || new Error('HubSpot falhou apos retries');
}
