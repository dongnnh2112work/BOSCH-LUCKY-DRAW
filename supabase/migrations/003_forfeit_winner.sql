-- Forfeit absent winners: free one prize slot, keep employee out of pool.

alter table public.winners
  add column if not exists status text not null default 'awarded'
    check (status in ('awarded', 'forfeited'));

alter table public.winners
  add column if not exists forfeited_at timestamptz;

create or replace function public.draw_winners(
  selected_prize_id uuid,
  requested_count integer default 1
)
returns table (
  winner_id uuid,
  employee_id uuid,
  employee_code text,
  title text,
  full_name text,
  prize_name text,
  won_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  selected_employee public.employees%rowtype;
  selected_prize public.prizes%rowtype;
  created_winner public.winners%rowtype;
  awarded_count integer;
  actual_count integer;
  created_ids uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select p.* into selected_prize
  from public.prizes p
  where p.id = selected_prize_id and p.is_active
  for update;

  if not found then
    raise exception 'Giải thưởng không tồn tại hoặc đã tắt';
  end if;

  select count(*)::integer into awarded_count
  from public.winners w
  where w.prize_id = selected_prize_id
    and coalesce(w.status, 'awarded') = 'awarded';

  if awarded_count >= selected_prize.quantity then
    raise exception 'Giải thưởng đã đủ số lượng';
  end if;

  actual_count := least(
    greatest(coalesce(requested_count, 1), 1),
    10,
    selected_prize.quantity - awarded_count
  );

  for selected_employee in
    select e.*
    from public.employees e
    where e.is_active and e.won_at is null
    order by random()
    limit actual_count
    for update skip locked
  loop
    update public.employees e
    set won_at = now()
    where e.id = selected_employee.id;

    insert into public.winners (employee_id, prize_id, status)
    values (selected_employee.id, selected_prize_id, 'awarded')
    returning * into created_winner;

    created_ids := array_append(created_ids, created_winner.id);

    return query select
      created_winner.id,
      selected_employee.id,
      selected_employee.employee_code,
      selected_employee.title,
      selected_employee.full_name,
      selected_prize.name,
      created_winner.won_at;
  end loop;

  if cardinality(created_ids) = 0 then
    raise exception 'Không còn nhân viên hợp lệ để quay';
  end if;

  update public.draw_state
  set phase = 'spinning',
      prize_id = selected_prize_id,
      winner_id = created_ids[1],
      winner_ids = created_ids,
      sequence = sequence + 1,
      updated_at = now()
  where id = true;
end;
$$;

-- Drop old signature if return columns changed in a prior attempt
drop function if exists public.forfeit_winner(uuid);

create or replace function public.forfeit_winner(p_winner_id uuid)
returns table (
  out_winner_id uuid,
  out_prize_id uuid,
  remaining_awarded integer,
  remaining_slots integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.winners%rowtype;
  selected_prize public.prizes%rowtype;
  current_ids uuid[] := '{}'::uuid[];
  next_ids uuid[] := '{}'::uuid[];
  awarded_count integer;
  was_on_display boolean := false;
  prize_quantity integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select * into target
  from public.winners
  where id = p_winner_id
  for update;

  if not found then
    raise exception 'Không tìm thấy người trúng thưởng';
  end if;

  if coalesce(target.status, 'awarded') <> 'awarded' then
    raise exception 'Người này đã được đánh dấu không nhận giải';
  end if;

  update public.winners
  set status = 'forfeited',
      forfeited_at = now()
  where id = p_winner_id;

  -- Keep employees.won_at so they cannot re-enter the pool.

  select * into selected_prize
  from public.prizes
  where id = target.prize_id;

  prize_quantity := coalesce(selected_prize.quantity, 0);

  select count(*)::integer into awarded_count
  from public.winners w
  where w.prize_id = target.prize_id
    and coalesce(w.status, 'awarded') = 'awarded';

  select coalesce(ds.winner_ids, '{}'::uuid[])
  into current_ids
  from public.draw_state ds
  where ds.id = true
  for update;

  was_on_display := p_winner_id = any (current_ids);
  next_ids := array_remove(current_ids, p_winner_id);

  if was_on_display then
    if coalesce(cardinality(next_ids), 0) = 0 then
      update public.draw_state ds
      set phase = 'idle',
          winner_id = null,
          winner_ids = '{}'::uuid[],
          sequence = ds.sequence + 1,
          updated_at = now()
      where ds.id = true;
    else
      update public.draw_state ds
      set phase = 'winner',
          winner_id = next_ids[1],
          winner_ids = next_ids,
          sequence = ds.sequence + 1,
          updated_at = now()
      where ds.id = true;
    end if;
  end if;

  out_winner_id := p_winner_id;
  out_prize_id := target.prize_id;
  remaining_awarded := awarded_count;
  remaining_slots := greatest(prize_quantity - awarded_count, 0);
  return next;
end;
$$;

revoke all on function public.forfeit_winner(uuid) from public, anon, authenticated;
grant execute on function public.forfeit_winner(uuid) to service_role;
grant execute on function public.draw_winners(uuid, integer) to service_role;

create or replace function public.reset_draw()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  -- Clear FK references before deleting winners
  update public.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}'::uuid[],
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from public.winners where id is not null;
  update public.employees set won_at = null where won_at is not null;
end;
$$;

revoke all on function public.reset_draw() from public, anon, authenticated;
grant execute on function public.reset_draw() to service_role;
