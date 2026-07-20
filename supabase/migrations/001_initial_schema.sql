create extension if not exists pgcrypto;

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique,
  title text not null,
  full_name text not null,
  is_active boolean not null default true,
  won_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.prizes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  quantity integer not null check (quantity > 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.winners (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null unique references public.employees(id) on delete restrict,
  prize_id uuid not null references public.prizes(id) on delete restrict,
  won_at timestamptz not null default now(),
  status text not null default 'awarded' check (status in ('awarded', 'forfeited')),
  forfeited_at timestamptz
);

create type public.draw_phase as enum ('idle', 'spinning', 'revealing', 'winner');

create table public.draw_state (
  id boolean primary key default true check (id),
  phase public.draw_phase not null default 'idle',
  prize_id uuid references public.prizes(id) on delete set null,
  winner_id uuid references public.winners(id) on delete set null,
  winner_ids uuid[] not null default '{}',
  sequence bigint not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.draw_state (id) values (true) on conflict do nothing;

create index employees_eligible_idx
  on public.employees (is_active, won_at)
  where is_active and won_at is null;
create index winners_prize_idx on public.winners (prize_id, won_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger employees_touch_updated_at
before update on public.employees
for each row execute function public.touch_updated_at();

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
language plpgsql
security definer
set search_path = public
as $$
declare
  selected_employee public.employees%rowtype;
  selected_prize public.prizes%rowtype;
  created_winner public.winners%rowtype;
  awarded_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('lucky-draw'));

  select * into selected_prize
  from public.prizes
  where id = selected_prize_id and is_active
  for update;

  if not found then
    raise exception 'Giải thưởng không tồn tại hoặc đã tắt';
  end if;

  select count(*) into awarded_count
  from public.winners
  where prize_id = selected_prize_id
    and status = 'awarded';

  if awarded_count >= selected_prize.quantity then
    raise exception 'Giải thưởng đã đủ số lượng';
  end if;

  select * into selected_employee
  from public.employees
  where is_active and won_at is null
  order by random()
  limit 1
  for update skip locked;

  if not found then
    raise exception 'Không còn nhân viên hợp lệ để quay';
  end if;

  update public.employees
  set won_at = now()
  where id = selected_employee.id;

  insert into public.winners (employee_id, prize_id)
  values (selected_employee.id, selected_prize_id)
  returning * into created_winner;

  update public.draw_state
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

alter table public.employees enable row level security;
alter table public.prizes enable row level security;
alter table public.winners enable row level security;
alter table public.draw_state enable row level security;

create policy "Public can read employees" on public.employees for select using (true);
create policy "Public can read prizes" on public.prizes for select using (true);
create policy "Public can read winners" on public.winners for select using (true);
create policy "Public can read draw state" on public.draw_state for select using (true);

revoke all on function public.draw_winner(uuid) from public, anon, authenticated;
revoke all on function public.reset_draw() from public, anon, authenticated;
grant execute on function public.draw_winner(uuid) to service_role;
grant execute on function public.reset_draw() to service_role;

alter publication supabase_realtime add table public.draw_state;
