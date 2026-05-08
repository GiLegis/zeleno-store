import { hubspotRequest } from '../lib/hubspot.js';
import { HUBSPOT_PIPELINE_LOJA, DEAL_STAGES } from '../config/constants.js';
import { isIgnoredLineItem, normalizeProductName, parseMoney } from '../lib/normalizers.js';
import { logger } from '../lib/logger.js';

const MAX_DEAL_HISTORY = 5;
const pipelineStageCache = new Map();

export async function getDeal(dealId) {
  const properties = [
    'dealname', 'dealstage', 'pipeline', 'createdate', 'hs_lastmodifieddate'
  ].join(',');
  return hubspotRequest(`/crm/v3/objects/deals/${dealId}?properties=${properties}`);
}

export async function getAssociatedDeals(contactId) {
  const data = await hubspotRequest(`/crm/v4/objects/contacts/${contactId}/associations/deals`);
  return (data.results || []).map((item) => item.toObjectId || item.id).filter(Boolean);
}

export async function getAssociatedLineItems(dealId) {
  const data = await hubspotRequest(`/crm/v4/objects/deals/${dealId}/associations/line_items`);
  return (data.results || []).map((item) => item.toObjectId || item.id).filter(Boolean);
}

export async function getLineItem(lineItemId) {
  const properties = [
    'name', 'price', 'quantity', 'hs_product_id', 'createdate', 'hs_lastmodifieddate'
  ].join(',');
  return hubspotRequest(`/crm/v3/objects/line_items/${lineItemId}?properties=${properties}`);
}

export async function getPipelineStageLabel(pipelineId, stageId) {
  if (!pipelineId || !stageId) return '';
  const cacheKey = `${pipelineId}:${stageId}`;
  if (pipelineStageCache.has(cacheKey)) return pipelineStageCache.get(cacheKey);
  try {
    const pipeline = await hubspotRequest(`/crm/v3/pipelines/deals/${encodeURIComponent(pipelineId)}`);
    const stages = pipeline?.stages || [];
    const found = stages.find((s) => String(s.id) === String(stageId));
    const label = found?.label || String(stageId);
    pipelineStageCache.set(cacheKey, label);
    return label;
  } catch {
    return String(stageId || '');
  }
}

export async function getDealsDetailedForContact(contactId) {
  const dealIds = await getAssociatedDeals(contactId);
  if (!dealIds.length) return [];

  const deals = await Promise.all(
    dealIds.map((dealId) => getDeal(dealId).catch(() => null))
  );

  const valid = deals.filter(Boolean).sort((a, b) => {
    const da = new Date(a.properties?.hs_lastmodifieddate || a.properties?.createdate || 0).getTime();
    const db = new Date(b.properties?.hs_lastmodifieddate || b.properties?.createdate || 0).getTime();
    return db - da;
  });

  const result = [];
  for (const deal of valid.slice(0, MAX_DEAL_HISTORY)) {
    const liIds = await getAssociatedLineItems(deal.id).catch(() => []);
    const lis = await Promise.all(liIds.map((id) => getLineItem(id).catch(() => null)));
    const items = lis.filter(Boolean).map((it) => ({
      nome: it.properties?.name || 'Sem nome',
      quantidade: Number(it.properties?.quantity) || 0,
      preco: parseMoney(it.properties?.price) ?? 0
    }));
    const stageLabel = await getPipelineStageLabel(
      deal.properties?.pipeline || '',
      deal.properties?.dealstage || ''
    );
    result.push({
      nome: deal.properties?.dealname || 'Pedido sem nome',
      etapaNome: stageLabel || 'Sem etapa',
      criadoEm: deal.properties?.createdate || '',
      atualizadoEm: deal.properties?.hs_lastmodifieddate || '',
      itens: items
    });
  }
  return result;
}

export async function getAuthorizedLineItemNamesForEmail(email, contactId) {
  const dealIds = await getAssociatedDeals(contactId);
  if (!dealIds.length) return [];

  const deals = await Promise.all(dealIds.map((id) => getDeal(id).catch(() => null)));
  const valid = deals.filter(Boolean).sort((a, b) => {
    const da = new Date(a.properties?.hs_lastmodifieddate || 0).getTime();
    const db = new Date(b.properties?.hs_lastmodifieddate || 0).getTime();
    return db - da;
  });

  const allNames = [];
  for (const deal of valid) {
    const liIds = await getAssociatedLineItems(deal.id).catch(() => []);
    if (!liIds.length) continue;
    const lis = await Promise.all(liIds.map((id) => getLineItem(id).catch(() => null)));
    for (const item of lis.filter(Boolean)) {
      const name = item.properties?.name || '';
      if (!name || isIgnoredLineItem(name)) continue;
      allNames.push(normalizeProductName(name));
    }
  }
  return [...new Set(allNames.filter(Boolean))];
}

export async function associateDealToContact(dealId, contactId) {
  if (!dealId || !contactId) return;
  await hubspotRequest(
    `/crm/v4/objects/deals/${dealId}/associations/contacts/${contactId}`,
    {
      method: 'PUT',
      body: JSON.stringify([{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 5 }])
    }
  ).catch((err) => logger.warn({ err: err.message, dealId, contactId }, '[deals] associate falhou'));
}

export async function createOrUpdateLojaDeal({
  existingDealId,
  contactId,
  contactName,
  email,
  hubspotOwnerId,
  total,
  idPedidoLoja,
  stage
}) {
  const properties = {
    dealname: `Pedido ${contactName || email} — ${idPedidoLoja}`,
    dealstage: stage,
    pipeline: HUBSPOT_PIPELINE_LOJA,
    amount: String(total),
    id_pedido_loja: idPedidoLoja,
    forma_de_pagamento: 'Mercado Pago - Site Loja',
    hubspot_owner_id: hubspotOwnerId || ''
  };

  let deal;
  if (existingDealId) {
    deal = await hubspotRequest(`/crm/v3/objects/deals/${existingDealId}`, {
      method: 'PATCH',
      body: JSON.stringify({ properties })
    });
  } else {
    deal = await hubspotRequest('/crm/v3/objects/deals', {
      method: 'POST',
      body: JSON.stringify({ properties })
    });
    await associateDealToContact(deal.id, contactId);
  }
  return deal;
}

export async function moveDealStage(dealId, dealstage, extraProperties = {}) {
  return hubspotRequest(`/crm/v3/objects/deals/${dealId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      properties: { dealstage, ...extraProperties }
    })
  });
}
