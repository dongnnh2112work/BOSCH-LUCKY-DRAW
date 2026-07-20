alter table public.draw_state
add column if not exists winner_ids uuid[] not null default '{}';

update public.draw_state
set winner_ids = case
  when winner_id is null then '{}'
  else array[winner_id]
end
where cardinality(winner_ids) = 0;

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

  select count(*) into awarded_count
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

    insert into public.winners (employee_id, prize_id)
    values (selected_employee.id, selected_prize_id)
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

create or replace function public.draw_winner(selected_prize_id uuid)
returns table (
  winner_id uuid,
  employee_id uuid,
  employee_code text,
  title text,
  full_name text,
  prize_name text,
  won_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select * from public.draw_winners(selected_prize_id, 1);
$$;

create or replace function public.reset_draw()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  update public.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}',
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from public.winners where id is not null;
  update public.employees set won_at = null where won_at is not null;
end;
$$;

revoke all on function public.draw_winners(uuid, integer) from public, anon, authenticated;
grant execute on function public.draw_winners(uuid, integer) to service_role;
revoke all on function public.reset_draw() from public, anon, authenticated;
grant execute on function public.reset_draw() to service_role;
