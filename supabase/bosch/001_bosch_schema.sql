-- BOSCH Lucky Draw: isolated schema `bosch` (does NOT touch schema `public`).
begin;
create schema if not exists bosch;

-- ===== 001_initial_schema.sql =====
create extension if not exists pgcrypto;

create table bosch.employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique,
  title text not null,
  full_name text not null,
  is_active boolean not null default true,
  won_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table bosch.prizes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  quantity integer not null check (quantity > 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table bosch.winners (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null unique references bosch.employees(id) on delete restrict,
  prize_id uuid not null references bosch.prizes(id) on delete restrict,
  won_at timestamptz not null default now(),
  status text not null default 'awarded' check (status in ('awarded', 'forfeited')),
  forfeited_at timestamptz
);

create type bosch.draw_phase as enum ('idle', 'spinning', 'revealing', 'winner');

create table bosch.draw_state (
  id boolean primary key default true check (id),
  phase bosch.draw_phase not null default 'idle',
  prize_id uuid references bosch.prizes(id) on delete set null,
  winner_id uuid references bosch.winners(id) on delete set null,
  winner_ids uuid[] not null default '{}',
  sequence bigint not null default 0,
  updated_at timestamptz not null default now()
);

insert into bosch.draw_state (id) values (true) on conflict do nothing;

create index employees_eligible_idx
  on bosch.employees (is_active, won_at)
  where is_active and won_at is null;
create index winners_prize_idx on bosch.winners (prize_id, won_at desc);

create or replace function bosch.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger employees_touch_updated_at
before update on bosch.employees
for each row execute function bosch.touch_updated_at();

create or replace function bosch.draw_winner(selected_prize_id uuid)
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
set search_path = bosch
as $$
declare
  selected_employee bosch.employees%rowtype;
  selected_prize bosch.prizes%rowtype;
  created_winner bosch.winners%rowtype;
  awarded_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select * into selected_prize
  from bosch.prizes
  where id = selected_prize_id and is_active
  for update;

  if not found then
    raise exception 'Giải thưởng không tồn tại hoặc đã tắt';
  end if;

  select count(*) into awarded_count
  from bosch.winners
  where prize_id = selected_prize_id
    and status = 'awarded';

  if awarded_count >= selected_prize.quantity then
    raise exception 'Giải thưởng đã đủ số lượng';
  end if;

  select * into selected_employee
  from bosch.employees
  where is_active and won_at is null
  order by random()
  limit 1
  for update skip locked;

  if not found then
    raise exception 'Không còn nhân viên hợp lệ để quay';
  end if;

  update bosch.employees
  set won_at = now()
  where id = selected_employee.id;

  insert into bosch.winners (employee_id, prize_id)
  values (selected_employee.id, selected_prize_id)
  returning * into created_winner;

  update bosch.draw_state
  set phase = 'spinning',
      prize_id = selected_prize_id,
      winner_id = created_winner.id,
      winner_ids = array[created_winner.id],
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  return query select
    created_winner.id,
    selected_employee.id,
    selected_employee.employee_code,
    selected_employee.title,
    selected_employee.full_name,
    selected_prize.name,
    created_winner.won_at;
end;
$$;

create or replace function bosch.reset_draw()
returns void language plpgsql security definer set search_path = bosch as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  update bosch.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}',
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from bosch.winners where id is not null;
  update bosch.employees set won_at = null where won_at is not null;
end;
$$;

alter table bosch.employees enable row level security;
alter table bosch.prizes enable row level security;
alter table bosch.winners enable row level security;
alter table bosch.draw_state enable row level security;

create policy "Public can read employees" on bosch.employees for select using (true);
create policy "Public can read prizes" on bosch.prizes for select using (true);
create policy "Public can read winners" on bosch.winners for select using (true);
create policy "Public can read draw state" on bosch.draw_state for select using (true);

revoke all on function bosch.draw_winner(uuid) from public, anon, authenticated;
revoke all on function bosch.reset_draw() from public, anon, authenticated;
grant execute on function bosch.draw_winner(uuid) to service_role;
grant execute on function bosch.reset_draw() to service_role;

alter publication supabase_realtime add table bosch.draw_state;


-- ===== 002_batch_draw.sql =====
alter table bosch.draw_state
add column if not exists winner_ids uuid[] not null default '{}';

update bosch.draw_state
set winner_ids = case
  when winner_id is null then '{}'
  else array[winner_id]
end
where cardinality(winner_ids) = 0;

create or replace function bosch.draw_winners(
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
set search_path = bosch
as $$
declare
  selected_employee bosch.employees%rowtype;
  selected_prize bosch.prizes%rowtype;
  created_winner bosch.winners%rowtype;
  awarded_count integer;
  actual_count integer;
  created_ids uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select p.* into selected_prize
  from bosch.prizes p
  where p.id = selected_prize_id and p.is_active
  for update;

  if not found then
    raise exception 'Giải thưởng không tồn tại hoặc đã tắt';
  end if;

  select count(*) into awarded_count
  from bosch.winners w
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
    from bosch.employees e
    where e.is_active and e.won_at is null
    order by random()
    limit actual_count
    for update skip locked
  loop
    update bosch.employees e
    set won_at = now()
    where e.id = selected_employee.id;

    insert into bosch.winners (employee_id, prize_id)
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

  update bosch.draw_state
  set phase = 'spinning',
      prize_id = selected_prize_id,
      winner_id = created_ids[1],
      winner_ids = created_ids,
      sequence = sequence + 1,
      updated_at = now()
  where id = true;
end;
$$;

create or replace function bosch.draw_winner(selected_prize_id uuid)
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
set search_path = bosch
as $$
  select * from bosch.draw_winners(selected_prize_id, 1);
$$;

create or replace function bosch.reset_draw()
returns void language plpgsql security definer set search_path = bosch as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  update bosch.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}',
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from bosch.winners where id is not null;
  update bosch.employees set won_at = null where won_at is not null;
end;
$$;

revoke all on function bosch.draw_winners(uuid, integer) from public, anon, authenticated;
grant execute on function bosch.draw_winners(uuid, integer) to service_role;
revoke all on function bosch.reset_draw() from public, anon, authenticated;
grant execute on function bosch.reset_draw() to service_role;


-- ===== 003_forfeit_winner.sql =====
-- Forfeit absent winners: free one prize slot, keep employee out of pool.

alter table bosch.winners
  add column if not exists status text not null default 'awarded'
    check (status in ('awarded', 'forfeited'));

alter table bosch.winners
  add column if not exists forfeited_at timestamptz;

create or replace function bosch.draw_winners(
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
set search_path = bosch
as $$
declare
  selected_employee bosch.employees%rowtype;
  selected_prize bosch.prizes%rowtype;
  created_winner bosch.winners%rowtype;
  awarded_count integer;
  actual_count integer;
  created_ids uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select p.* into selected_prize
  from bosch.prizes p
  where p.id = selected_prize_id and p.is_active
  for update;

  if not found then
    raise exception 'Giải thưởng không tồn tại hoặc đã tắt';
  end if;

  select count(*)::integer into awarded_count
  from bosch.winners w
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
    from bosch.employees e
    where e.is_active and e.won_at is null
    order by random()
    limit actual_count
    for update skip locked
  loop
    update bosch.employees e
    set won_at = now()
    where e.id = selected_employee.id;

    insert into bosch.winners (employee_id, prize_id, status)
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

  update bosch.draw_state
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
drop function if exists bosch.forfeit_winner(uuid);

create or replace function bosch.forfeit_winner(p_winner_id uuid)
returns table (
  out_winner_id uuid,
  out_prize_id uuid,
  remaining_awarded integer,
  remaining_slots integer
)
language plpgsql
security definer
set search_path = bosch
as $$
declare
  target bosch.winners%rowtype;
  selected_prize bosch.prizes%rowtype;
  current_ids uuid[] := '{}'::uuid[];
  next_ids uuid[] := '{}'::uuid[];
  awarded_count integer;
  was_on_display boolean := false;
  prize_quantity integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select * into target
  from bosch.winners
  where id = p_winner_id
  for update;

  if not found then
    raise exception 'Không tìm thấy người trúng thưởng';
  end if;

  if coalesce(target.status, 'awarded') <> 'awarded' then
    raise exception 'Người này đã được đánh dấu không nhận giải';
  end if;

  update bosch.winners
  set status = 'forfeited',
      forfeited_at = now()
  where id = p_winner_id;

  -- Keep employees.won_at so they cannot re-enter the pool.

  select * into selected_prize
  from bosch.prizes
  where id = target.prize_id;

  prize_quantity := coalesce(selected_prize.quantity, 0);

  select count(*)::integer into awarded_count
  from bosch.winners w
  where w.prize_id = target.prize_id
    and coalesce(w.status, 'awarded') = 'awarded';

  select coalesce(ds.winner_ids, '{}'::uuid[])
  into current_ids
  from bosch.draw_state ds
  where ds.id = true
  for update;

  was_on_display := p_winner_id = any (current_ids);
  next_ids := array_remove(current_ids, p_winner_id);

  if was_on_display then
    if coalesce(cardinality(next_ids), 0) = 0 then
      update bosch.draw_state ds
      set phase = 'idle',
          winner_id = null,
          winner_ids = '{}'::uuid[],
          sequence = ds.sequence + 1,
          updated_at = now()
      where ds.id = true;
    else
      update bosch.draw_state ds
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

revoke all on function bosch.forfeit_winner(uuid) from public, anon, authenticated;
grant execute on function bosch.forfeit_winner(uuid) to service_role;
grant execute on function bosch.draw_winners(uuid, integer) to service_role;

create or replace function bosch.reset_draw()
returns void
language plpgsql
security definer
set search_path = bosch
as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  -- Clear FK references before deleting winners
  update bosch.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}'::uuid[],
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from bosch.winners where id is not null;
  update bosch.employees set won_at = null where won_at is not null;
end;
$$;

revoke all on function bosch.reset_draw() from public, anon, authenticated;
grant execute on function bosch.reset_draw() to service_role;


-- ===== 004_fix_reset_draw.sql =====
-- Fix reset: DELETE must include a WHERE clause (Supabase safety rule).

create or replace function bosch.reset_draw()
returns void
language plpgsql
security definer
set search_path = bosch
as $$
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  update bosch.draw_state
  set phase = 'idle',
      prize_id = null,
      winner_id = null,
      winner_ids = '{}'::uuid[],
      sequence = sequence + 1,
      updated_at = now()
  where id = true;

  delete from bosch.winners where id is not null;
  update bosch.employees set won_at = null where won_at is not null;
end;
$$;

revoke all on function bosch.reset_draw() from public, anon, authenticated;
grant execute on function bosch.reset_draw() to service_role;


-- ===== 005_employee_department.sql =====
-- Add department (phòng ban) to employees and draw RPC results.

alter table bosch.employees
  add column if not exists department text not null default '';

-- Return type changed: drop wrappers first, then recreate.
drop function if exists bosch.draw_winner(uuid);
drop function if exists bosch.draw_winners(uuid, integer);

create or replace function bosch.draw_winners(
  selected_prize_id uuid,
  requested_count integer default 1
)
returns table (
  winner_id uuid,
  employee_id uuid,
  employee_code text,
  title text,
  full_name text,
  department text,
  prize_name text,
  won_at timestamptz
)
language plpgsql
security definer
set search_path = bosch
as $$
declare
  selected_employee bosch.employees%rowtype;
  selected_prize bosch.prizes%rowtype;
  created_winner bosch.winners%rowtype;
  awarded_count integer;
  actual_count integer;
  created_ids uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select p.* into selected_prize
  from bosch.prizes p
  where p.id = selected_prize_id and p.is_active
  for update;

  if not found then
    raise exception 'Giải thưởng không tồn tại hoặc đã tắt';
  end if;

  select count(*)::integer into awarded_count
  from bosch.winners w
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
    from bosch.employees e
    where e.is_active and e.won_at is null
    order by random()
    limit actual_count
    for update skip locked
  loop
    update bosch.employees e
    set won_at = now()
    where e.id = selected_employee.id;

    insert into bosch.winners (employee_id, prize_id, status)
    values (selected_employee.id, selected_prize_id, 'awarded')
    returning * into created_winner;

    created_ids := array_append(created_ids, created_winner.id);

    return query select
      created_winner.id,
      selected_employee.id,
      selected_employee.employee_code,
      selected_employee.title,
      selected_employee.full_name,
      selected_employee.department,
      selected_prize.name,
      created_winner.won_at;
  end loop;

  if cardinality(created_ids) = 0 then
    raise exception 'Không còn nhân viên hợp lệ để quay';
  end if;

  update bosch.draw_state
  set phase = 'spinning',
      prize_id = selected_prize_id,
      winner_id = created_ids[1],
      winner_ids = created_ids,
      sequence = sequence + 1,
      updated_at = now()
  where id = true;
end;
$$;

create or replace function bosch.draw_winner(selected_prize_id uuid)
returns table (
  winner_id uuid,
  employee_id uuid,
  employee_code text,
  title text,
  full_name text,
  department text,
  prize_name text,
  won_at timestamptz
)
language sql
security definer
set search_path = bosch
as $$
  select * from bosch.draw_winners(selected_prize_id, 1);
$$;

revoke all on function bosch.draw_winners(uuid, integer) from public, anon, authenticated;
revoke all on function bosch.draw_winner(uuid) from public, anon, authenticated;
grant execute on function bosch.draw_winners(uuid, integer) to service_role;
grant execute on function bosch.draw_winner(uuid) to service_role;


-- ===== 006_prize_description.sql =====
-- Prize value / description shown on LED display under prize name.

alter table bosch.prizes
  add column if not exists description text not null default '';


-- ===== grants (API roles need explicit access on a custom schema) =====
grant usage on schema bosch to anon, authenticated, service_role;
grant all on all tables in schema bosch to service_role;
grant select on all tables in schema bosch to anon, authenticated;
grant all on all sequences in schema bosch to service_role;
grant execute on all functions in schema bosch to service_role;

-- ===== seed =====
insert into bosch.prizes (id, name, description, quantity, sort_order, is_active) values ('3a00e69f-dec1-5b12-a890-e9615ba5537f','1st PRIZE','Bosch Dishwasher · Series 4 · Germany',1,1,true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('c1c98ea8-72ca-5dc9-8d69-58de4d350660','35178057','','Nguyen Hoang My Duyen','BGSV/GM',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('0c88009a-2809-5936-85d0-980ffdec2926','28402784','','Nguyen Tran Lan Vy','BGSV/GM',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('3108f268-9c53-5540-8df0-48b86d812a16','33526462','','Tran Thanh Tam','MS/EET',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('4d90084b-9965-5468-bb09-d8edc88c5198','33995339','','Nguyen Minh Duc','MS/ECA-VM',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('6b9d49ba-5445-5c6d-a170-2dd380d196b6','33514572','','Nguyen Thanh Viet','MS/ETA',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('9efbcea4-2f9a-54ec-bb01-fd8050cd7330','34457132','','Do Dong Loc','GR/FCM-Hc1',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('92616649-925f-5851-94a6-548aa31fce64','33775460','','Nguyen Quang Tho','SX',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('56150589-2e0c-5c06-a5d4-2e87987aa7d5','35157695','','Nguyen Huy Quan','MS/ECA-VM',true) on conflict (id) do nothing;
insert into bosch.employees (id, employee_code, title, full_name, department, is_active) values ('1b12c480-85a4-5b7e-be1e-256baf653788','33516062','','DAM THI MY DUYEN','SO',true) on conflict (id) do nothing;
commit;
