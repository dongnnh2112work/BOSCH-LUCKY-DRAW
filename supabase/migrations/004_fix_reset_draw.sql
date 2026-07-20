-- Fix reset: clear draw_state references before deleting winners (FK-safe).

create or replace function public.reset_draw()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  update public.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}'::uuid[],
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from public.winners;
  update public.employees set won_at = null;
end;
$$;

revoke all on function public.reset_draw() from public, anon, authenticated;
grant execute on function public.reset_draw() to service_role;
