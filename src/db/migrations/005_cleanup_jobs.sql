-- Migration 005: funcoes de limpeza expirados
-- Roda via Supabase pg_cron OU via job no servidor (preferimos servidor pra evitar
-- dependencia de extensoes nao habilitadas em todos os planos Supabase).

create or replace function public.cleanup_expired_sessions()
returns integer language plpgsql security definer as $$
declare
  removed_count integer;
begin
  delete from public.sessions where expires_at < now() returning 1 into removed_count;
  get diagnostics removed_count = row_count;
  return coalesce(removed_count, 0);
end;
$$;

create or replace function public.cleanup_expired_carts()
returns integer language plpgsql security definer as $$
declare
  removed_count integer;
begin
  -- Carts cujo expires_at passou E nao estao em pagamento pendente E nao estao realizados
  delete from public.carts
   where expires_at is not null
     and expires_at < now()
     and (hubspot_stage is null or hubspot_stage not in ('1193276289', '1178465132'))
  returning 1 into removed_count;
  get diagnostics removed_count = row_count;
  return coalesce(removed_count, 0);
end;
$$;

comment on function public.cleanup_expired_sessions is 'Remove sessoes expiradas. Chamar a cada 15min.';
comment on function public.cleanup_expired_carts is 'Remove carts ativos expirados. Preserva carts em PAGAMENTO_PENDENTE/REALIZADO.';
