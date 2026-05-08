# LGPD — Zeleno Store

Zeleno Meds = associacao brasileira de cannabis medicinal. Trata dados de saude
de pacientes (categoria especial — Art. 11 LGPD). Este documento mapeia o
tratamento de dados pessoais feito pela Loja.

## Dados pessoais tratados

| Categoria | Dados | Finalidade | Base legal | Onde fica |
|---|---|---|---|---|
| Identificacao | nome, CPF, email, telefone | Cadastro do paciente | Consentimento (cadastro) + Execucao de contrato | HubSpot CRM |
| Endereco | logradouro, numero, bairro, cidade, UF, CEP | Entrega do pedido | Execucao de contrato | HubSpot CRM |
| Saude (especial) | receita medica, laudo (upload) | Conformidade ANVISA p/ associativismo | Consentimento expresso (Art. 11, §1, I) | Apps Script (Drive Zeleno) |
| Financeiro | saldo da carteira | Programa de fidelidade | Execucao de contrato | HubSpot CRM |
| Pagamento | token de cartao, ultimos 4 digitos | Cobranca | Execucao de contrato | Mercado Pago (PCI-DSS) |
| Tecnico | IP, user-agent | Anti-fraude e auditoria | Legitimo interesse (Art. 7, IX) | Supabase `audit_log` |

## Onde NAO armazenamos dados sensiveis

- **Senha**: armazenada como HMAC-SHA256 no HubSpot. Plaintext nunca persiste.
- **Token de sessao**: gerado server-side, validado contra Supabase `sessions`.
- **Cartao de credito**: nunca toca nosso backend. Tokenizado pelo SDK do Mercado Pago no front.
- **CPF**: armazenado no HubSpot. Nao persiste em Supabase (nem em payloads de sessao/cart).
  Em logs eh redatado pelo Pino, em audit_log eh substituido por hash sha256 do email.

## Direitos do titular (Capitulo III)

| Direito | Como atender |
|---|---|
| Confirmacao de tratamento (Art. 18, I) | Endpoint `/api/area-cliente` (logado) mostra dados que temos |
| Acesso (II) | Mesma area cliente. Para dump completo: contatar CSCx |
| Correcao (III) | Cadastro/area cliente permite editar (pendente UI) |
| Anonimizacao/eliminacao (IV) | **Pendente**: criar endpoint `/api/conta/excluir` que limpa Supabase + flag HubSpot |
| Portabilidade (V) | Sob demanda: export JSON via CSCx |
| Eliminacao apos consentimento (VI) | Idem (IV) |
| Info sobre compartilhamento (VII) | Lista dessa pagina |
| Revogacao de consentimento (IX) | Pendente — implementar opt-out de marketing |

## Compartilhamento com terceiros (controladores em conjunto / operadores)

| Terceiro | Papel | Dados | Acordo |
|---|---|---|---|
| HubSpot Inc. | Operador | nome, email, CPF, telefone, endereco, historico de compras | Termos HubSpot + DPA |
| Mercado Pago | Controlador (pagamento) | nome, email, CPF, dados de cartao | Termos MP |
| Supabase | Operador | sessoes, carts, hash de email no audit_log | Termos Supabase + DPA |
| Vercel | Operador (hosting) | logs HTTP (com redact) | Termos Vercel |
| Apps Script (Google) | Operador (planilhas) | uploads de receitas/RG | Termos Google Workspace |
| n8n | Operador (workflows) | eventos de pedido, email | Self-hosted (interno) |

## Auditoria (Art. 37)

`audit_log` registra:
- `login_ok` / `login_fail_*`
- `logout`
- `senha_reset_request`
- `senha_redefinida`
- `cadastro` (created/updated)
- `checkout` (planejado)

Cada registro contem:
- `event_type`, `contact_id`, `email_hash`, `ip_address`, `user_agent`, `occurred_at`

Email plaintext NAO eh armazenado no audit_log. Hash SHA-256 permite consulta posterior
(busca por `sha256(email)`) sem expor PII.

**Retencao**: 5 anos (alinhado com prazos prescricionais civis e fiscais).

## Politica de retencao

| Dado | Retencao | Justificativa |
|---|---|---|
| Sessoes ativas | 8h sem atividade | Operacional |
| Carrinhos ativos | 30 min | Operacional |
| Carrinhos em pagamento pendente | 1 dia | Operacional |
| Carrinhos pagos (historico) | 5 anos | Fiscal/contabil |
| Audit log | 5 anos | LGPD Art. 37 |
| Webhook events | 90 dias | Troubleshooting |
| Dados de paciente (HubSpot) | Indeterminado enquanto associado | Vinculo associativo + receita medica |
| Apos exclusao de conta | 30 dias soft delete + hard delete | Possibilita reverter exclusao acidental |

> **TODO**: implementar job mensal que purga `webhook_events > 90 dias` no Supabase.

## Encarregado (DPO)

A Zeleno Meds deve nomear um Encarregado pelo Tratamento de Dados (Art. 41).
Contato: a definir e publicar na Politica de Privacidade do site.

## Incidente de seguranca

Em caso de violacao de dados (Art. 48):
1. Conter o incidente.
2. Documentar: o que vazou, quando, quantos titulares afetados.
3. Comunicar ANPD e titulares em prazo razoavel (definicao do DPO).

## Checklist de conformidade

- [x] Coleta minima (so dados necessarios pro pedido)
- [x] Consentimento explicito (`aceiteTermos` no cadastro)
- [x] Dados em transito criptografados (HTTPS via Vercel + Supabase)
- [x] Dados em repouso criptografados (Supabase encrypt at rest)
- [x] Controle de acesso (service role key, RLS habilitado)
- [x] Logs de auditoria
- [x] Mascaramento de PII em logs
- [ ] Politica de Privacidade publicada no site
- [ ] Encarregado nomeado e contato publicado
- [ ] Endpoint de exclusao de conta
- [ ] Endpoint de portabilidade (dump JSON)
- [ ] Treinamento da equipe em LGPD
