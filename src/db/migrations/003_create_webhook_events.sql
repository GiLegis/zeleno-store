-- Migration 003: log de eventos de webhook (idempotencia + auditoria)
--
-- PACT: "Idempotency key em operacoes criticas (pagamento)".
-- Antes de processar um payment.id do Mercado Pago verifica se ja existe.
-- Se sim, retorna o resultado anterior sem reprocessar.

create table if not exists public.webhook_events (
  id            uuid        primary key default gen_random_uuid(),
  source        text        not null,           -- 'mercadopago' | 'hubspot' | etc
  event_type    text        not null,           -- 'payment' | 'deal.propertyChange' etc
  external_id   text        not null,           -- payment.id ou eventId do provedor
  signature_ok  boolean     not null default false,
  -- payload bruto pra reprocessamento e auditoria. SEM dados de cartao
  -- (ja vem mascarado do MP, mas truncamos pra seguranca extra).
  payload       jsonb       not null,
  result        jsonb,
  status        text        not null default 'received',  -- received | processed | failed | duplicate
  error_message text,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz
);

-- Idempotency: um mesmo external_id por source so pode ser processado uma vez.
create unique index if not exists uq_webhook_events_source_external
  on public.webhook_events(source, external_id);

create index if not exists idx_webhook_events_status on public.webhook_events(status);
create index if not exists idx_webhook_events_received_at on public.webhook_events(received_at desc);

alter table public.webhook_events enable row level security;

comment on table public.webhook_events is 'Idempotencia de webhooks. UNIQUE(source,external_id) bloqueia duplicacao.';
