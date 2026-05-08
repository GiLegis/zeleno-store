-- Migration 002: carrinhos persistidos
-- Substitui o Map em memoria. Permite recuperar carrinho apos restart / em serverless.

create table if not exists public.carts (
  session_token   uuid        primary key references public.sessions(token) on delete cascade,
  contact_id      text        not null,
  email           text        not null,
  items           jsonb       not null default '[]'::jsonb,
  -- HubSpot deal correlato. Criado quando cart vira "abandonado" / "pagamento pendente".
  hubspot_deal_id text,
  hubspot_stage   text,
  id_pedido_loja  text,
  total_centavos  bigint      not null default 0,
  -- TTL do carrinho (CART_TTL_MIN = 30min). Se NULL, nao expira automaticamente.
  expires_at      timestamptz,
  -- TTL distinto para pagamento pendente (PAGAMENTO_PENDENTE_TTL_MIN = 1 dia).
  pag_pendente_expires_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_carts_contact_id on public.carts(contact_id);
create index if not exists idx_carts_expires_at on public.carts(expires_at);
create index if not exists idx_carts_deal_id on public.carts(hubspot_deal_id);

alter table public.carts enable row level security;

-- Trigger: updated_at automatico
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_carts_updated_at on public.carts;
create trigger trg_carts_updated_at
  before update on public.carts
  for each row execute function public.set_updated_at();

comment on table public.carts is 'Carrinhos ativos. TTL 30min sem atividade -> abandonado. Apos checkout, TTL 1 dia.';
comment on column public.carts.items is 'Array de {produtoId,nome,preco,quantidade,sku,fornecedor,categoria}.';
