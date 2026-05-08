-- Migration 001: tabela de sessoes da Loja
-- Substitui o Map em memoria que se perdia em restart e nao funcionava em serverless multi-instance.
--
-- Decisao: armazenar dados de sessao (incluindo dealHistory e wallet) em JSONB
-- ao inves de re-buscar do HubSpot a cada request. TTL via expires_at.

create extension if not exists pgcrypto;

create table if not exists public.sessions (
  token         uuid        primary key default gen_random_uuid(),
  email         text        not null,
  contact_id    text        not null,
  contact_name  text,
  hubspot_owner_id text,
  -- Dados nao-sensiveis em cache. CPF / senha NUNCA aqui.
  payload       jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  ip_address    inet,
  user_agent    text
);

create index if not exists idx_sessions_email on public.sessions(email);
create index if not exists idx_sessions_contact_id on public.sessions(contact_id);
create index if not exists idx_sessions_expires_at on public.sessions(expires_at);

-- RLS: defesa em profundidade. Service role do servidor pula RLS, mas habilitar
-- garante que se algum cliente pegar a anon key acidentalmente nao consegue ler.
alter table public.sessions enable row level security;

-- Nenhuma policy = acesso negado para anon/authenticated. Service role passa.

comment on table public.sessions is 'Sessoes ativas da Loja (token -> contato HubSpot). TTL: SESSION_TTL_MIN.';
comment on column public.sessions.payload is 'Cache de wallet, allowedLineItems, purchaseHistoryNames. NUNCA armazenar senha/CPF.';
