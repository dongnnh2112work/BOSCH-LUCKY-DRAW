-- Prize value / description shown on LED display under prize name.

alter table public.prizes
  add column if not exists description text not null default '';
