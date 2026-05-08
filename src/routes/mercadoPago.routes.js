import { Router } from 'express';
import { env } from '../config/env.js';
import { validateBody } from '../middleware/validate.js';
import { schemaPagamento } from '../lib/validators.js';
import { webhookLimiter } from '../middleware/security.js';
import {
  getPayment,
  createPayment,
  validateWebhookSignature,
  registerWebhookEvent,
  markWebhookProcessed,
  markWebhookFailed
} from '../services/mercadoPago.js';
import { moveDealStage } from '../services/deals.js';
import { DEAL_STAGES } from '../config/constants.js';
import { notifyN8n } from '../services/notifications.js';
import { logger } from '../lib/logger.js';

const router = Router();

router.get('/api/mercado-pago/public-key', (req, res) => {
  if (!env.MERCADO_PAGO_PUBLIC_KEY) {
    return res.status(503).json({ success: false, message: 'Public Key do Mercado Pago nao configurada' });
  }
  return res.json({ success: true, publicKey: env.MERCADO_PAGO_PUBLIC_KEY });
});

router.post('/api/mercado-pago/pagamento', validateBody(schemaPagamento), async (req, res) => {
  try {
    const data = req.validated;
    const transactionAmount = Number(data.transaction_amount || data.amount || 0);
    if (!transactionAmount || transactionAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Valor do pagamento invalido' });
    }

    const payment = await createPayment({
      transaction_amount: transactionAmount,
      token: data.token,
      description: data.description || 'Pedido Zeleno Store',
      installments: Number(data.installments || 1),
      payment_method_id: data.payment_method_id,
      issuer_id: data.issuer_id,
      payer: {
        email: data.payer?.email || data.email || '',
        identification: data.payer?.identification || data.identification || undefined
      },
      external_reference: data.dealId
        ? `zeleno-${data.dealId}-${Date.now()}`
        : `zeleno-${Date.now()}`
    });

    return res.json({
      success: true,
      id: payment.id,
      status: payment.status,
      status_detail: payment.status_detail,
      point_of_interaction: payment.point_of_interaction || null,
      payment
    });
  } catch (err) {
    logger.error({ err: err.message, statusCode: err.statusCode }, '[mp/pagamento] erro');
    return res.status(err.statusCode || 500).json({
      success: false,
      message: 'Erro ao processar pagamento'
    });
  }
});

router.get('/api/mercado-pago/pagamento/:paymentId', async (req, res) => {
  try {
    const payment = await getPayment(req.params.paymentId);
    return res.json({
      success: true,
      payment,
      id: payment.id,
      status: payment.status,
      transaction_amount: payment.transaction_amount,
      payer: payment.payer,
      external_reference: payment.external_reference
    });
  } catch (err) {
    logger.error({ err: err.message }, '[mp/get] erro');
    return res.status(err.statusCode || 500).json({ success: false, message: 'Erro ao buscar pagamento' });
  }
});

/**
 * Webhook de notificacao do Mercado Pago.
 *
 * Fluxo:
 *  1. Validar HMAC (PACT: HMAC validation)
 *  2. Idempotency check (PACT: idempotency key)
 *  3. Buscar payment no MP (so confiar na fonte oficial)
 *  4. Se aprovado, mover deal HubSpot para PAGAMENTO_REALIZADO
 *     -> O Core (Cloud Function webhookHubSpot do CSCx) escuta esse stage e debita estoque.
 *     -> NAO chamamos Core direto da Loja. HubSpot eh o bus.
 */
router.post('/api/mercado-pago/webhook', webhookLimiter, async (req, res) => {
  // Sempre responder 200 rapido pro MP nao reenviar; processamento pode falhar internamente
  // mas idempotency garante que reenvios nao reprocessem.
  let eventRowId = null;

  try {
    const sig = validateWebhookSignature(req);
    if (!sig.valid) {
      logger.warn({ reason: sig.reason }, '[mp-webhook] assinatura invalida');
      // Mesmo invalido respondemos 200 pra nao expor "valid signature" enumeration
      // mas registramos com signature_ok=false e nao processamos.
    }

    const { type, data } = req.body || {};
    if (type !== 'payment' || !data?.id) {
      return res.status(200).json({ received: true });
    }

    const paymentId = String(data.id);

    // Idempotencia
    const reg = await registerWebhookEvent({
      externalId: paymentId,
      payload: req.body,
      signatureOk: sig.valid
    });
    eventRowId = reg.eventRow?.id;

    if (!reg.isNew) {
      logger.info({ paymentId }, '[mp-webhook] duplicate (already processed)');
      return res.status(200).json({ received: true, duplicate: true });
    }

    if (!sig.valid && env.IS_PRODUCTION) {
      // Em prod, sem assinatura valida, registramos mas NAO processamos.
      await markWebhookFailed(eventRowId, `assinatura invalida: ${sig.reason}`);
      return res.status(200).json({ received: true });
    }

    // Buscar payment no MP (fonte oficial, nao confiar no body do webhook pra valor)
    const payment = await getPayment(paymentId);

    if (payment.status !== 'approved') {
      await markWebhookProcessed(eventRowId, { status: payment.status });
      return res.status(200).json({ received: true, status: payment.status });
    }

    const externalRef = payment.external_reference || '';
    const parts = externalRef.split('-');
    const dealId = parts[1] || '';

    if (!dealId) {
      logger.warn({ externalRef }, '[mp-webhook] external_reference sem dealId');
      await markWebhookProcessed(eventRowId, { warning: 'sem dealId' });
      return res.status(200).json({ received: true, message: 'Pagamento aprovado, mas sem dealId no external_reference' });
    }

    // Move deal para PAGAMENTO_REALIZADO. O webhookHubSpot do Core (CSCx) escuta isso.
    await moveDealStage(dealId, DEAL_STAGES.PAGAMENTO_REALIZADO, {
      id_da_transacao_nsu: String(payment.id),
      forma_de_pagamento: 'Mercado Pago - Site Loja'
    });

    notifyN8n('payment.confirmed', {
      deal_id: dealId,
      payment_id: String(payment.id),
      payment_type: payment.payment_type_id || '',
      amount: payment.transaction_amount,
      external_ref: externalRef,
      paid_at: payment.date_approved || new Date().toISOString()
    });

    await markWebhookProcessed(eventRowId, { dealId, paymentId });
    return res.status(200).json({ received: true, success: true, dealId, paymentId });
  } catch (err) {
    logger.error({ err: err.message }, '[mp-webhook] erro');
    if (eventRowId) await markWebhookFailed(eventRowId, err.message);
    // Devolve 200 pra evitar reenvio em loop. Erros sao registrados em webhook_events.status='failed'.
    return res.status(200).json({ received: true, error: 'erro interno' });
  }
});

router.post('/api/mercado-pago/confirmar/:paymentId', async (req, res) => {
  try {
    const payment = await getPayment(req.params.paymentId);

    if (payment.status !== 'approved') {
      return res.json({ success: false, status: payment.status, message: 'Pagamento ainda nao aprovado', payment });
    }

    const externalRef = payment.external_reference || '';
    const parts = externalRef.split('-');
    const dealId = parts[1] || '';

    if (!dealId) {
      return res.status(400).json({
        success: false,
        message: 'Pagamento aprovado, mas sem dealId no external_reference',
        external_reference: externalRef
      });
    }

    await moveDealStage(dealId, DEAL_STAGES.PAGAMENTO_REALIZADO, {
      id_da_transacao_nsu: String(payment.id),
      forma_de_pagamento: 'Mercado Pago - Site Loja'
    });

    return res.json({ success: true, dealId, paymentId: payment.id, status: payment.status, payment });
  } catch (err) {
    logger.error({ err: err.message }, '[mp/confirmar] erro');
    return res.status(err.statusCode || 500).json({ success: false, message: 'Erro ao confirmar pagamento' });
  }
});

export default router;
