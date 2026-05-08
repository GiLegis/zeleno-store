/**
 * Constantes de negocio centralizadas.
 *
 * Toda mudanca de TTL, pipeline ou propriedade HubSpot deve ser refletida aqui,
 * NUNCA hardcoded em rotas/services.
 */

// === Estoque / produtos ===
export const GRAMAS_POR_UNIDADE = 5;
export const MARGEM_SEGURANCA_UNIDADES = 10; // 10 unidades = 50g (alinhado com Core)

// === HubSpot Loja ===
export const HUBSPOT_PIPELINE_LOJA = '801819034';

export const DEAL_STAGES = Object.freeze({
  CARRINHO_ABANDONADO: '1178273601',
  PAGAMENTO_PENDENTE: '1193276289',
  PAGAMENTO_REALIZADO: '1178465132'
});

// === HubSpot properties (nomes literais usados na API) ===
export const HUBSPOT_PRICE_PROPERTY = 'hs_price_brl';
export const HUBSPOT_WALLET_PROPERTY = 'saldo_loja';
export const HUBSPOT_REFERRAL_LINK_PROPERTY = 'link_para_indicar';
export const HUBSPOT_PASSWORD_PROPERTY = 'senha';
export const HUBSPOT_RESET_TOKEN_PROPERTY = 'senha_reset_token';
export const HUBSPOT_RESET_EXPIRES_PROPERTY = 'senha_reset_expira';

export const CONTACT_CPF_PROPERTIES = Object.freeze([
  'cpf_',
  'cpf',
  'CPF',
  'numero_cpf',
  'cpf_paciente',
  'documento',
  'document_number',
  'hs_documento',
  'hs_cpf'
]);

export const DOCUMENT_COLUMN_MAP = Object.freeze({
  rg: 'rg',
  comprovante_residencia: 'comprovante de residencia',
  receitas: 'receitas',
  termos_associativos: 'termos associativos',
  autorizacao_anvisa: 'autorização anvisa'
});

// === TTL (alinhamento de tempo Loja x HubSpot x Core) ===
// Reservas no Core (referencia, nao usado direto aqui):
//   - Orcamento Aprovado .... 30 min
//   - Link de Pagamento ..... 1 dia
//
// Loja:
export const CART_TTL_MIN = 30; // 30 minutos sem atividade -> "abandonado"
export const PAGAMENTO_PENDENTE_TTL_MIN = 24 * 60; // 1 dia (24h)
export const SESSION_TTL_MIN = 60 * 8; // 8 horas
export const PASSWORD_RESET_TTL_MIN = 60; // 1 hora

// === HubSpot timeouts internos ao token / dependencias ===
export const HUBSPOT_BASE_URL = 'https://api.hubapi.com';
export const MERCADO_PAGO_API_URL = 'https://api.mercadopago.com';

// === Limites HTTP ===
export const JSON_BODY_LIMIT = '5mb';
export const URLENCODED_BODY_LIMIT = '5mb';
export const FILE_UPLOAD_MAX_MB = 10;
