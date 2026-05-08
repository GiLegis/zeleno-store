import { hubspotRequest } from '../lib/hubspot.js';
import { HUBSPOT_PRICE_PROPERTY, GRAMAS_POR_UNIDADE } from '../config/constants.js';
import { extractImage, hasValidImage, isActiveStatus, parseMoney } from '../lib/normalizers.js';

export async function getAllStoreProducts() {
  const properties = [
    'name',
    HUBSPOT_PRICE_PROPERTY,
    'hs_images',
    'custo_unitario',
    'efeitos',
    'concentracao_thc',
    'concentracao_cbd',
    'canabinoide',
    'fornecedor',
    'categoria',
    'hs_status'
  ];

  const all = [];
  let after;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const url = new URL('/crm/v3/objects/products', 'https://api.hubapi.com');
    url.searchParams.set('limit', '100');
    properties.forEach((p) => url.searchParams.append('properties', p));
    if (after) url.searchParams.set('after', after);

    const data = await hubspotRequest(url.pathname + url.search);

    const page = (data.results || []).map((product) => {
      const p = product.properties || {};
      return {
        id: product.id,
        nome: p.name || 'Sem nome',
        imagem: extractImage(p.hs_images),
        preco: parseMoney(p[HUBSPOT_PRICE_PROPERTY]) ?? 0,
        custo: parseMoney(p.custo_unitario) ?? 0,
        efeitos: p.efeitos || '',
        thc: p.concentracao_thc || '',
        cbd: p.concentracao_cbd || '',
        canabinoide: p.canabinoide || '',
        fornecedor: p.fornecedor || '',
        categoria: p.categoria || '',
        status: p.hs_status || ''
      };
    });

    all.push(...page);
    if (!data.paging?.next?.after) break;
    after = data.paging.next.after;
  }

  return all.filter((p) => isActiveStatus(p.status) && hasValidImage(p.imagem));
}

export { GRAMAS_POR_UNIDADE };
