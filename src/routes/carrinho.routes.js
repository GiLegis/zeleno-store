import { Router } from 'express';
import { requireSession } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { schemaCarrinhoItem } from '../lib/validators.js';
import {
  getCart, upsertCart, deleteCart, setCartDeal, calcCartTotal
} from '../services/carts.js';
import { createOrUpdateLojaDeal } from '../services/deals.js';
import { DEAL_STAGES, CART_TTL_MIN, PAGAMENTO_PENDENTE_TTL_MIN } from '../config/constants.js';
import { notifyN8n } from '../services/notifications.js';
import { logger } from '../lib/logger.js';

const router = Router();

function gerarIdPedidoLoja() {
  return String(Date.now());
}

router.get('/api/carrinho', requireSession, async (req, res) => {
  const cart = await getCart(req.sessionToken);
  return res.json({
    success: true,
    carrinho: cart.items,
    total: calcCartTotal(cart.items),
    dealId: cart.hubspot_deal_id || null,
    etapa: cart.hubspot_stage || null,
    expira_em: cart.expires_at,
    pag_pendente_expira_em: cart.pag_pendente_expires_at,
    ttl_carrinho_min: CART_TTL_MIN,
    ttl_pagamento_pendente_min: PAGAMENTO_PENDENTE_TTL_MIN
  });
});

router.post('/api/carrinho/item', requireSession, validateBody(schemaCarrinhoItem), async (req, res) => {
  const { produtoId, nome, preco, quantidade, sku, fornecedor, categoria } = req.validated;

  const cart = await getCart(req.sessionToken);
  const items = [...(cart.items || [])];

  const existingIndex = items.findIndex((i) => String(i.produtoId) === String(produtoId));
  if (existingIndex >= 0) {
    items[existingIndex] = {
      ...items[existingIndex],
      produtoId,
      nome,
      preco,
      quantidade,
      sku: sku || items[existingIndex].sku || '',
      fornecedor: fornecedor || items[existingIndex].fornecedor || '',
      categoria: categoria || items[existingIndex].categoria || ''
    };
  } else {
    items.push({
      produtoId, nome, preco, quantidade,
      sku: sku || '',
      fornecedor: fornecedor || '',
      categoria: categoria || ''
    });
  }

  const updated = await upsertCart({
    sessionToken: req.sessionToken,
    contactId: req.session.contactId,
    email: req.session.email,
    items
  });

  return res.json({
    success: true,
    carrinho: updated.items,
    total: calcCartTotal(updated.items),
    dealId: updated.hubspot_deal_id || null,
    etapa: updated.hubspot_stage || null,
    expira_em: updated.expires_at,
    ttl_carrinho_min: CART_TTL_MIN
  });
});

router.delete('/api/carrinho/item/:produtoId', requireSession, async (req, res) => {
  const { produtoId } = req.params;
  const cart = await getCart(req.sessionToken);
  const items = (cart.items || []).filter((i) => String(i.produtoId) !== String(produtoId));

  const updated = await upsertCart({
    sessionToken: req.sessionToken,
    contactId: req.session.contactId,
    email: req.session.email,
    items
  });

  return res.json({
    success: true,
    carrinho: updated.items,
    total: calcCartTotal(updated.items),
    dealId: updated.hubspot_deal_id || null,
    etapa: updated.hubspot_stage || null
  });
});

router.delete('/api/carrinho', requireSession, async (req, res) => {
  await deleteCart(req.sessionToken);
  return res.json({ success: true, message: 'Carrinho limpo' });
});

router.post('/api/carrinho/abandonar', requireSession, async (req, res) => {
  try {
    let cart = await getCart(req.sessionToken);

    // Permite popular itens via body se cart estiver vazio (legado)
    if ((!cart.items || !cart.items.length) && Array.isArray(req.body.items)) {
      const items = req.body.items.map((it) => ({
        produtoId: it.produtoId || it.id,
        nome: it.nome,
        preco: Number(it.preco || 0),
        quantidade: Number(it.quantidade || 1),
        sku: it.sku || '',
        fornecedor: it.fornecedor || '',
        categoria: it.categoria || ''
      }));
      cart = await upsertCart({
        sessionToken: req.sessionToken,
        contactId: req.session.contactId,
        email: req.session.email,
        items
      });
    }

    if (!cart.items.length) {
      return res.json({ success: true, message: 'Carrinho vazio, nada a fazer.' });
    }

    // Idempotencia: nao cria deal se ja em PAGAMENTO_PENDENTE/REALIZADO
    if (cart.hubspot_stage === DEAL_STAGES.PAGAMENTO_PENDENTE) {
      return res.json({ success: true, message: 'Ja em pagamento pendente.', dealId: cart.hubspot_deal_id });
    }
    if (cart.hubspot_stage === DEAL_STAGES.PAGAMENTO_REALIZADO) {
      return res.json({ success: true, message: 'Ja pago.', dealId: cart.hubspot_deal_id });
    }

    const total = calcCartTotal(cart.items);
    const idPedidoLoja = cart.id_pedido_loja || gerarIdPedidoLoja();

    const deal = await createOrUpdateLojaDeal({
      existingDealId: cart.hubspot_deal_id,
      contactId: req.session.contactId,
      contactName: req.session.contactName,
      email: req.session.email,
      hubspotOwnerId: req.session.hubspotOwnerId,
      total,
      idPedidoLoja,
      stage: DEAL_STAGES.CARRINHO_ABANDONADO
    });

    await setCartDeal({
      sessionToken: req.sessionToken,
      hubspotDealId: deal.id,
      hubspotStage: DEAL_STAGES.CARRINHO_ABANDONADO,
      idPedidoLoja
    });

    notifyN8n('cart.abandoned', {
      hubspot_id: req.session.contactId,
      deal_id: deal.id,
      email: req.session.email,
      itens: cart.items,
      total
    });

    return res.json({
      success: true,
      dealId: deal.id,
      etapa: DEAL_STAGES.CARRINHO_ABANDONADO,
      message: 'Carrinho abandonado acionado.'
    });
  } catch (err) {
    logger.error({ err: err.message }, '[carrinho/abandonar] erro');
    return res.status(500).json({ success: false, message: 'Erro ao abandonar carrinho' });
  }
});

router.post('/api/checkout', requireSession, async (req, res) => {
  try {
    const cart = await getCart(req.sessionToken);
    if (!cart.items.length) {
      return res.status(400).json({ success: false, message: 'Carrinho vazio' });
    }

    const total = calcCartTotal(cart.items);
    const idPedidoLoja = cart.id_pedido_loja || gerarIdPedidoLoja();

    const deal = await createOrUpdateLojaDeal({
      existingDealId: cart.hubspot_deal_id,
      contactId: req.session.contactId,
      contactName: req.session.contactName,
      email: req.session.email,
      hubspotOwnerId: req.session.hubspotOwnerId,
      total,
      idPedidoLoja,
      stage: DEAL_STAGES.PAGAMENTO_PENDENTE
    });

    await setCartDeal({
      sessionToken: req.sessionToken,
      hubspotDealId: deal.id,
      hubspotStage: DEAL_STAGES.PAGAMENTO_PENDENTE,
      idPedidoLoja
    });

    notifyN8n('checkout.started', {
      hubspot_id: req.session.contactId,
      deal_id: deal.id,
      email: req.session.email,
      itens: cart.items,
      total
    });

    return res.json({
      success: true,
      dealId: deal.id,
      idPedidoLoja,
      total,
      etapa: DEAL_STAGES.PAGAMENTO_PENDENTE,
      ttl_pagamento_pendente_min: PAGAMENTO_PENDENTE_TTL_MIN,
      message: 'Checkout iniciado. Voce tem 1 dia para concluir o pagamento.'
    });
  } catch (err) {
    logger.error({ err: err.message }, '[checkout] erro');
    return res.status(500).json({ success: false, message: 'Erro ao iniciar checkout' });
  }
});

export default router;
