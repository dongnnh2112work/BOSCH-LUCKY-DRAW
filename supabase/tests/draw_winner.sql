begin;

insert into public.employees (employee_code, title, full_name) values
  ('TEST-001', 'Anh', 'Test Employee 1'),
  ('TEST-002', 'Chị', 'Test Employee 2');

insert into public.prizes (id, name, quantity, sort_order) values
  ('00000000-0000-0000-0000-000000000101', 'Test Prize A', 1, 1001),
  ('00000000-0000-0000-0000-000000000102', 'Test Prize B', 1, 1002);

select * from public.draw_winner('00000000-0000-0000-0000-000000000101');
select * from public.draw_winner('00000000-0000-0000-0000-000000000102');

do $$
declare
  distinct_people integer;
begin
  select count(distinct employee_id) into distinct_people
  from public.winners
  where prize_id in (
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000102'
  );
  if distinct_people <> 2 then
    raise exception 'Expected two distinct winners, got %', distinct_people;
  end if;
end;
$$;

do $$
begin
  perform public.draw_winner('00000000-0000-0000-0000-000000000101');
  raise exception 'Expected prize quota exception';
exception
  when others then
    if sqlerrm = 'Expected prize quota exception' then
      raise;
    end if;
    if sqlerrm <> 'Giải thưởng đã đủ số lượng' then
      raise exception 'Unexpected error: %', sqlerrm;
    end if;
end;
$$;

rollback;
