import { z } from 'zod';

/**
 * Validadores reutilizaveis para entrada de usuario.
 * PACT: "Validacao de input em toda entrada de usuario (tipo, formato, tamanho maximo)".
 */

export function onlyDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

export function isValidPassword(password) {
  const value = String(password || '');
  return value.length >= 8 && value.length <= 128 && /[A-Za-zÀ-ÿ]/.test(value) && /\d/.test(value);
}

export function isValidCpf(cpf) {
  const value = onlyDigits(cpf);
  if (value.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(value)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(value[i]) * (10 - i);
  let digit = 11 - (sum % 11);
  if (digit >= 10) digit = 0;
  if (digit !== Number(value[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(value[i]) * (11 - i);
  digit = 11 - (sum % 11);
  if (digit >= 10) digit = 0;

  return digit === Number(value[10]);
}

// === Schemas Zod (input das rotas publicas) ===

export const schemaLogin = z.object({
  email: z.string().email().max(200),
  senha: z.string().min(1).max(128)
});

export const schemaSenhaEsqueci = z.object({
  email: z.string().email().max(200)
});

export const schemaSenhaRedefinir = z.object({
  email: z.string().email().max(200),
  token: z.string().min(32).max(256),
  novaSenha: z.string().min(8).max(128),
  confirmarSenha: z.string().min(8).max(128).optional()
});

export const schemaCadastro = z.object({
  nome: z.string().min(2).max(150),
  email: z.string().email().max(200),
  cpf: z.string().min(11).max(20),
  celular: z.string().min(10).max(20).optional().or(z.literal('')),
  telefone: z.string().min(10).max(20).optional().or(z.literal('')),
  whatsapp: z.string().min(10).max(20).optional().or(z.literal('')),
  senha: z.string().min(8).max(128),
  confirmarSenha: z.string().min(8).max(128),
  aceiteTermos: z.union([z.boolean(), z.string()]),
  logradouro: z.string().max(200).optional(),
  endereco: z.string().max(200).optional(),
  numero: z.string().max(20).optional(),
  bairro: z.string().max(100).optional(),
  complemento: z.string().max(100).optional(),
  cidade: z.string().max(100).optional(),
  uf: z.string().max(2).optional(),
  cep: z.string().max(20).optional()
}).passthrough();

export const schemaCarrinhoItem = z.object({
  produtoId: z.union([z.string(), z.number()]).transform(String),
  nome: z.string().min(1).max(300),
  preco: z.union([z.string(), z.number()]).transform(Number).pipe(z.number().min(0).max(1_000_000)),
  quantidade: z.union([z.string(), z.number()]).transform(Number).pipe(z.number().int().min(1).max(1000)),
  sku: z.string().max(100).optional(),
  fornecedor: z.string().max(100).optional(),
  categoria: z.string().max(100).optional()
});

export const schemaUploadDocumento = z.object({
  tipo: z.enum(['rg', 'comprovante_residencia', 'receitas', 'termos_associativos', 'autorizacao_anvisa']),
  cliente: z.string().max(200).optional(),
  email: z.string().email().max(200).optional(),
  arquivoNome: z.string().max(300),
  mimeType: z.string().max(100),
  arquivoBase64: z.string().min(1)
});

export const schemaPagamento = z.object({
  transaction_amount: z.union([z.string(), z.number()]).transform(Number).pipe(z.number().min(0.01)).optional(),
  amount: z.union([z.string(), z.number()]).transform(Number).pipe(z.number().min(0.01)).optional(),
  token: z.string().min(1).max(500),
  description: z.string().max(300).optional(),
  installments: z.union([z.string(), z.number()]).transform(Number).pipe(z.number().int().min(1).max(24)).optional(),
  payment_method_id: z.string().min(1).max(100),
  issuer_id: z.union([z.string(), z.number()]).transform(String).optional(),
  payer: z.object({
    email: z.string().email().max(200).optional(),
    identification: z.object({
      type: z.string().max(20).optional(),
      number: z.string().max(20).optional()
    }).optional()
  }).optional(),
  email: z.string().email().max(200).optional(),
  identification: z.object({
    type: z.string().max(20).optional(),
    number: z.string().max(20).optional()
  }).optional(),
  dealId: z.string().max(50).optional()
}).passthrough();
