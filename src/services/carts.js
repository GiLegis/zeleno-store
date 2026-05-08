import { supabase, requireSupabase } from '../lib/supabase.js';
import { logger } from '../lib/logger.js';
import {
  CART_TTL_MIN,
  PAGAMENTO_PENDENTE_TTL_MIN,
  DEAL_STAGES
} from '../config/constants.js';

/**
 * Carts persistidos em Supabase.
 *
 * Estados de TTL:
 *  - "ativo" (sem deal HubSpot ou em CARRINHO_ABANDONADO): expires_at = now + 30min
 *  - "pagamento pendente" (apos checkout): pag_pendente_expires_at = now + 1 dia
 *  - "pagamento realizado": expires_at e pag_pendente_expires_at = NULL (preserva)
 */

function ttlExpires(minutes) {
  return new Date(Date.now() + minutes * 60 * 1000).toISOString();
}

function calcCartTotal(items) {
  return (items || []).reduce((sum, item) => {
    return sum + Number(item.preco || 0) * Number(item.quantidade || 1);
  }, 0);
}

function totalCentavos(items) {
  return Math.round(calcCartTotal(items) * 100);
}

const EMPTY_CART = Object.freeze({
  items: [],
  hubspot_deal_id: null,
  hubspot_stage: null,
  id_pedido_loja: null,
  total: 0,
  expires_at: null,
  pag_pendente_expires_at: null
});

export async function getCart(sessionToken) {
  const client = supabase();
  if (!client || !sessionToken) return { ...EMPTY_CART };

  const { data, error } = await client
    .from('carts')
    .select('*')
    .eq('session_token', sessionToken)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error.message }, '[carts] get');
    return { ...EMPTY_CART };
  }
  if (!data) return { ...EMPTY_CART };

  return {
    items: data.items || [],
    hubspot_deal_id: data.hubspot_deal_id,
    hubspot_stage: data.hubspot_stage,
    id_pedido_loja: data.id_pedido_loja,
    total: (data.total_centavos || 0) / 100,
    expires_at: data.expires_at,
    pag_pendente_expires_at: data.pag_pendente_expires_at
  };
}

/**
 * Upsert do carrinho. Usado quando adiciona/remove item.
 * Reseta o TTL de carrinho ativo para now + CART_TTL_MIN.
 */
export async function upsertCart({
  sessionToken,
  contactId,
  email,
  items
}) {
  const client = requireSupabase();

  const safeItems = (items || []).map((item) => ({
    produtoId: String(item.produtoId || ''),
    nome: String(item.nome || '').slice(0, 300),
    preco: Number(item.preco || 0),
    quantidade: Number(item.quantidade || 1),
    sku: String(item.sku || '').slice(0, 100),
    fornecedor: String(item.fornecedor || '').slice(0, 100),
    categoria: String(item.categoria || '').slice(0, 100)
  }));

  const { error } = await client.from('carts').upsert({
    session_token: sessionToken,
    contact_id: contactId,
    email,
    items: safeItems,
    total_centavos: totalCentavos(safeItems),
    expires_at: ttlExpires(CART_TTL_MIN)
  }, { onConflict: 'session_token' });

  if (error) {
    logger.error({ err: error.message }, '[carts] upsert');
    throw new Error('Falha ao atualizar carrinho');
  }

  return getCart(sessionToken);
}

export async function deleteCart(sessionToken) {
  const client = supabase();
  if (!client) return;
  await client.from('carts').delete().eq('session_token', sessionToken);
}

export async function setCartDeal({
  sessionToken,
  hubspotDealId,
  hubspotStage,
  idPedidoLoja
}) {
  const client = requireSupabase();

  // Define TTL conforme stage:
  //  - PAGAMENTO_PENDENTE: pag_pendente_expires_at = now + 1 dia, expires_at NULL
  //  - PAGAMENTO_REALIZADO: ambos NULL (cart persiste indefinidamente como historico)
  //  - CARRINHO_ABANDONADO: expires_at = now + 30min (mantem TTL atual)
  const isPagPendente = hubspotStage === DEAL_STAGES.PAGAMENTO_PENDENTE;
  const isPago = hubspotStage === DEAL_STAGES.PAGAMENTO_REALIZADO;

  const update = {
    hubspot_deal_id: hubspotDealId || null,
    hubspot_stage: hubspotStage || null,
    id_pedido_loja: idPedidoLoja || null
  };

  if (isPago) {
    update.expires_at = null;
    update.pag_pendente_expires_at = null;
  } else if (isPagPendente) {
    update.expires_at = null;
    update.pag_pendente_expires_at = ttlExpires(PAGAMENTO_PENDENTE_TTL_MIN);
  } else {
    update.expires_at = ttlExpires(CART_TTL_MIN);
    update.pag_pendente_expires_at = null;
  }

  const { error } = await client
    .from('carts')
    .update(update)
    .eq('session_token', sessionToken);

  if (error) {
    logger.error({ err: error.message }, '[carts] setCartDeal');
    throw new Error('Falha ao atualizar deal do carrinho');
  }
}

/**
 * Lista carrinhos que expiraram (TTL 30min) e ainda estao em estado ativo
 * (sem deal ou em CARRINHO_ABANDONADO). Util pra job de notificacao n8n.
 */
export async function listExpiredActiveCarts(limit = 100) {
  const client = supabase();
  if (!client) return [];
  const { data } = await client
    .from('carts')
    .select('*')
    .lte('expires_at', new Date().toISOString())
    .or(`hubspot_stage.is.null,hubspot_stage.eq.${DEAL_STAGES.CARRINHO_ABANDONADO}`)
    .limit(limit);
  return data || [];
}

export async function cleanupExpired() {
  const client = supabase();
  if (!client) return 0;
  const { error } = await client.rpc('cleanup_expired_carts');
  if (error) {
    logger.warn({ err: error.message }, '[carts] cleanup falhou');
    return 0;
  }
  return 1;
}

export { calcCartTotal };
