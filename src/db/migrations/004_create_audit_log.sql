-- Migration 004: trilha de auditoria para acoes sensiveis (LGPD)
--
-- LGPD Art. 37: controlador deve manter registro das operacoes de tratamento.
-- Logamos eventos como login, reset_senha, cadastro, checkout, alteracao_dados
-- com identificador do titular dos dados (contact_id) e IP de origem.
--
-- NUNCA armazenar senha, token completo, numero de cartao ou CPF aqui.

create table if not exists public.audit_log (
  id           bigserial    primary key,
  event_type   text         not null,    -- login_ok | login_fail | senha_reset_request | cadastro | checkout | logout
  contact_id   text,                     -- pode ser NULL em login_fail antes de identificar
  email_hash   text,                     -- sha256(email) - permite buscar sem armazenar email plain
  session_id   uuid         references public.sessions(token) on delete set null,
  ip_address   inet,
  user_agent   text,
  metadata     jsonb        not null default '{}'::jsonb,
  occurred_at  timestamptz  not null default now()
);

create index if not exists idx_audit_log_contact_id on public.audit_log(contact_id);
create index if not exists idx_audit_log_email_hash on public.audit_log(email_hash);
create index if not exists idx_audit_log_event_type on public.audit_log(event_type);
create index if not exists idx_audit_log_occurred_at on public.audit_log(occurred_at desc);

alter table public.audit_log enable row level security;

comment on table public.audit_log is 'Trilha LGPD de eventos sensiveis. Retencao recomendada: 5 anos.';
comment on column public.audit_log.email_hash is 'sha256(email) - permite consulta sem armazenar plaintext.';
