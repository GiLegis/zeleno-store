# Arquitetura — Zeleno Store

## Sistemas envolvidos

```
┌────────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Loja (Web)   │────▶│   HubSpot    │◀────│  Core (PWA)     │
│  Vercel + SPA  │     │     CRM      │     │  Firebase       │
└───────┬────────┘     └──────┬───────┘     └────────┬────────┘
        │                     │                       │
        │                     │  webhookHubSpot      │
        │                     ├───────────────────────▶
        │                     │                       │
        ▼                     ▼                       ▼
┌────────────────┐     ┌──────────────┐     ┌─────────────────┐
│   Supabase     │     │ Mercado Pago │     │  Firestore      │
│ sessions/carts │     │  payments    │     │   estoque       │
└────────────────┘     └──────────────┘     └─────────────────┘
```

## Fluxo de pedido (Loja)

1. Cliente loga (`POST /api/login`) — verifica em HubSpot, cria sessao no Supabase.
2. Cliente adiciona itens (`POST /api/carrinho/item`) — persistido em Supabase, TTL 30min.
3. Inatividade >30min: cron movera o cart para `CARRINHO_ABANDONADO` no HubSpot
   (rota `/api/carrinho/abandonar` chamada pelo n8n ou por cleanup do servidor).
4. Cliente faz checkout (`POST /api/checkout`) — cria deal HubSpot em `PAGAMENTO_PENDENTE`,
   cart ganha TTL 1 dia.
5. Cliente paga via Mercado Pago. MP envia webhook (`POST /api/mercado-pago/webhook`).
6. Webhook valida HMAC, registra em `webhook_events` (idempotencia), busca payment no MP
   (fonte oficial), e move deal para `PAGAMENTO_REALIZADO`.
7. **Core (Cloud Function `webhookHubSpot`)** escuta esse stage e debita estoque em Firestore.
   *A Loja nao chama o Core diretamente.* O HubSpot eh o barramento.

## Decisoes-chave

### Por que Supabase (e nao Firestore)?
- Loja precisa de SQL relacional pra carrinhos com TTL e idempotencia (UNIQUE constraints).
- Core ja usa Firestore. Manter dois bancos com proposito diferente reduz coupling.

### Por que Loja nao chama Core direto?
- HubSpot eh fonte unica de verdade pro pedido. Loja so precisa garantir que o deal HubSpot
  esta no stage correto. O Core ja escuta HubSpot via webhook existente.
- Reduz superficie de integracao: Loja nao precisa conhecer Cloud Functions URL/auth.
- Permite que o n8n insira/modifique tambem sem quebrar o fluxo.

### Por que TTL 30min no carrinho?
- Alinhado com TTL de "Orcamento Aprovado" no Core (30min).
- Tempo razoavel pra cliente decidir sem prender estoque indefinidamente.
- Cart timer anterior era 1min — mt agressivo.

### Por que TTL 1 dia em Pagamento Pendente?
- Cliente que iniciou checkout teve intencao concreta de comprar.
- 1 dia eh tempo suficiente pra processar PIX/boleto sem reservar estoque eternamente.
- Alinhado com TTL de "Link de Pagamento" no Core.

### Pipeline HubSpot da Loja vs CSCx
A Loja usa pipeline `801819034` com 3 stages:
- `1178273601` — Carrinho Abandonado
- `1193276289` — Pagamento Pendente
- `1178465132` — Pagamento Realizado

O Core (CSCx) usa pipeline `799744057` com 11 stages. Os dois pipelines sao distintos
mas o webhook do Core escuta `dealstage = PAGAMENTO_REALIZADO` em qualquer pipeline
(ver CLAUDE.md do Core).

> **Pendencia:** validar se o `webhookHubSpot` no Core ja reage ao stage `1178465132`
> da Loja, ou se precisa adicionar. Tarefa de segunda-feira apos teste real do estoque.

## Limitacoes conhecidas

1. **Cleanup de cart em serverless (Vercel)**: setInterval nao roda em runtime serverless.
   Usar Supabase pg_cron OU Vercel Cron Jobs chamando `/api/cleanup` (a criar).
2. **Sessao apos restart do servidor (dev)**: persiste no Supabase, ok.
3. **Multi-instance**: ok, sessoes/carts em Supabase resolvem.

## Plano de evolucao

- [ ] Migrar HMAC de senha para argon2id (sprint seguranca).
- [ ] Tracking de tentativas de login no audit_log + bloqueio temporario.
- [ ] Endpoint `/api/cleanup` chamado por Vercel Cron a cada 15min.
- [ ] Webhook receptor do Mercado Pago para chargeback/refund.
- [ ] Reserva de estoque na Loja antes do checkout (chamada Core hoje desligada,
      ativar segunda apos validacao).
