import { Router } from 'express';
import { getAllStoreProducts } from '../services/products.js';
import { getCouponsFromSheet, syncProductsToCouponsSheet, buildDiscountRuleFromSheetRow } from '../services/coupons.js';
import { GRAMAS_POR_UNIDADE } from '../config/constants.js';
import { env } from '../config/env.js';
import { normalizeProductName } from '../lib/normalizers.js';
import { logger } from '../lib/logger.js';

const router = Router();

router.get('/api/produtos', async (req, res) => {
  try {
    const allProducts = await getAllStoreProducts();

    syncProductsToCouponsSheet(allProducts.map((p) => p.nome))
      .catch((err) => logger.warn({ err: err.message }, '[produtos] sync cupons'));

    let coupons = [];
    try {
      const couponsResponse = await getCouponsFromSheet();
      coupons = couponsResponse.results || [];
    } catch (err) {
      logger.warn({ err: err.message }, '[produtos] getCoupons');
    }

    const rulesByName = new Map();
    const rulesById = new Map();

    for (const coupon of coupons) {
      const rule = buildDiscountRuleFromSheetRow(coupon);
      if (!rule) continue;
      const nameKey = normalizeProductName(rule.produto);
      const idKey = String(rule.produtoId || '').trim();
      if (nameKey) {
        if (!rulesByName.has(nameKey)) rulesByName.set(nameKey, []);
        rulesByName.get(nameKey).push(rule);
      }
      if (idKey) {
        if (!rulesById.has(idKey)) rulesById.set(idKey, []);
        rulesById.get(idKey).push(rule);
      }
    }

    const products = allProducts.map((product) => {
      const byId = rulesById.get(String(product.id)) || [];
      const byName = rulesByName.get(normalizeProductName(product.nome)) || [];
      const regrasDesconto = [...byId, ...byName];
      return {
        ...product,
        autorizado: true,
        recomprar: false,
        cupom: regrasDesconto[0] || null,
        descontos: regrasDesconto,
        gramasPorUnidade: GRAMAS_POR_UNIDADE
      };
    });

    return res.json({
      total: products.length,
      liberados: products.length,
      results: products,
      whatsappNumber: env.WHATSAPP_NUMBER
    });
  } catch (err) {
    logger.error({ err: err.message }, '[produtos] erro');
    return res.status(500).json({ erro: 'Erro interno ao buscar produtos' });
  }
});

router.get('/api/sincronizar-cupons', async (req, res) => {
  try {
    const allProducts = await getAllStoreProducts();
    const names = allProducts.map((p) => p.nome);
    const result = await syncProductsToCouponsSheet(names);
    return res.json({ success: true, totalProdutos: names.length, sync: result });
  } catch (err) {
    logger.error({ err: err.message }, '[sincronizar-cupons] erro');
    return res.status(500).json({ success: false, message: 'Erro ao sincronizar cupons' });
  }
});

export default router;
