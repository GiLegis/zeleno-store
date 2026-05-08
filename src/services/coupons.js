import { appsScriptRequest } from '../lib/appsScript.js';
import { env } from '../config/env.js';
import {
  parseGrams, parseMoney, parsePercent,
  normalizeCouponCode, normalizeProductName, normalizeText, readFirstValue
} from '../lib/normalizers.js';

export function getCouponsFromSheet() {
  return appsScriptRequest({ action: 'getCoupons' });
}

export function syncProductsToCouponsSheet(productNames) {
  return appsScriptRequest({
    action: 'syncProducts',
    secret: env.APPS_SCRIPT_SYNC_SECRET,
    products: productNames
  });
}

export function validateLoginInSheet(email, senha) {
  return appsScriptRequest({ action: 'validateLogin', email, senha });
}

function normalizeDiscountType(value) {
  const type = normalizeProductName(value);
  if (!type) return 'gramas';
  if (type.includes('cupom')) return 'cupom';
  if (type.includes('percent') || type.includes('porcent')) return 'percentual';
  if (type.includes('gram') || type.includes('valor')) return 'gramas';
  return type;
}

function isDiscountRowActive(coupon) {
  const activeValue = readFirstValue(coupon, ['ativo', 'active', 'habilitado', 'enabled']);
  if (!String(activeValue || '').trim()) return true;
  const v = normalizeText(activeValue);
  return ['sim', 's', 'yes', 'y', 'true', '1', 'ativo', 'active'].includes(v);
}

export function buildDiscountRuleFromSheetRow(coupon) {
  if (!coupon || !isDiscountRowActive(coupon)) return null;

  const productName = readFirstValue(coupon, ['produto', 'product', 'name', 'nome']);
  const productId = readFirstValue(coupon, ['produtoId', 'produto_id', 'productId', 'product_id', 'id']);
  const tipoDesconto = normalizeDiscountType(readFirstValue(coupon, ['tipo_desconto', 'tipoDesconto', 'tipo', 'desconto_tipo']));
  const minGramas = parseGrams(readFirstValue(coupon, ['min_gramas', 'minGramas', 'acima', 'acimaGramas', 'gramas_minimas']));
  const valorUnitario = parseMoney(readFirstValue(coupon, ['valor_unitario', 'valorUnitario', 'valor', 'preco_desconto', 'preco_com_desconto']));
  const percentual = parsePercent(readFirstValue(coupon, ['percentual', 'percent', 'porcentagem', 'desconto_percentual']));
  const codigoCupom = normalizeCouponCode(readFirstValue(coupon, ['cupom', 'codigo', 'codigo_cupom', 'coupon']));

  if (!productName && !productId) return null;
  if (tipoDesconto === 'gramas' && (!minGramas || valorUnitario == null)) return null;
  if (tipoDesconto === 'percentual' && percentual == null) return null;
  if (tipoDesconto === 'cupom' && (!codigoCupom || percentual == null)) return null;

  return {
    produto: productName,
    produtoId: productId ? String(productId) : '',
    tipoDesconto,
    acimaGramas: minGramas || 0,
    minGramas: minGramas || 0,
    valorUnitario: valorUnitario ?? null,
    percentual: percentual ?? null,
    cupom: codigoCupom,
    ativo: true
  };
}
