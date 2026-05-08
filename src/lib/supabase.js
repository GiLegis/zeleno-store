import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { logger } from './logger.js';

/**
 * Cliente Supabase com SERVICE ROLE KEY.
 *
 * IMPORTANTE: este cliente PULA RLS. Usar APENAS no backend.
 * Toda query no Supabase deve filtrar manualmente por session_token / contact_id
 * pra garantir isolamento entre clientes (PACT: "Usuario A ve dado do usuario B? NAO pode").
 *
 * RLS no Supabase eh ativado de qualquer forma como defesa em profundidade,
 * mas como aqui usamos service role, a verificacao recai sobre o codigo.
 */

let _client = null;

export function supabase() {
  if (_client) return _client;

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    logger.warn('[supabase] SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausentes. Funcoes que dependem de DB vao falhar.');
    return null;
  }

  _client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    },
    global: {
      headers: {
        'X-Client-Info': 'zeleno-store-server'
      }
    }
  });

  return _client;
}

/** Helper que lanca se Supabase indisponivel. Usar em rotas criticas. */
export function requireSupabase() {
  const client = supabase();
  if (!client) {
    const err = new Error('Supabase nao configurado');
    err.statusCode = 503;
    err.code = 'SUPABASE_UNAVAILABLE';
    throw err;
  }
  return client;
}

export default supabase;
