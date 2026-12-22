-- Pre-calculated state totals for the map's bottom panel (state + country views):
-- enrollment over time, enrollment by grade, and number of schools by level.
-- Adding these up live is too slow (over 1M enrollment rows), so they are stored here.
--
-- 1. Run this file in Supabase -> SQL Editor. Safe to re-run.
-- 2. Then fill the table from your computer:  cd nces-sync; npm run refresh-totals
--    (npm run sync also refreshes it automatically after loading new data.)

create table if not exists public.nces_state_rollup (
  state_code text not null,
  school_year int not null,
  -- 'total' = directory enrollment, bucket 0
  -- 'grade' = enrollment, bucket is the grade
  -- 'level' = number of schools, bucket 1 elementary, 2 middle, 3 high, 4 other/combined
  metric text not null check (metric in ('total', 'grade', 'level')),
  bucket int not null,
  value bigint not null,
  refreshed_at timestamptz not null default now(),
  primary key (state_code, school_year, metric, bucket)
);

create index if not exists nces_state_rollup_lookup_idx
  on public.nces_state_rollup (metric, school_year);

create index if not exists nces_district_directory_state_year_idx
  on public.nces_district_directory (state_location, school_year);

alter table public.nces_state_rollup enable row level security;

drop policy if exists "Approved users read nces_state_rollup" on public.nces_state_rollup;
create policy "Approved users read nces_state_rollup"
  on public.nces_state_rollup for select
  using ((select public.is_approved()));

revoke all on public.nces_state_rollup from anon, authenticated;
grant select on public.nces_state_rollup to authenticated;
grant all on public.nces_state_rollup to service_role;

-- Recalculate one state and year. Small steps keep each call under the API time limit.
create or replace function public.nces_refresh_state_rollup(p_state text, p_year int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  delete from public.nces_state_rollup r
  where r.state_code = p_state and r.school_year = p_year;

  insert into public.nces_state_rollup (state_code, school_year, metric, bucket, value)
  select p_state, p_year, 'total', 0, sum(greatest(dd.enrollment, 0))::bigint
  from public.nces_district_directory dd
  where dd.state_location = p_state and dd.school_year = p_year
  having sum(greatest(dd.enrollment, 0)) > 0

  union all

  select p_state, p_year, 'grade', de.grade, sum(greatest(de.enrollment, 0))::bigint
  from public.nces_district_directory dd
  join public.nces_district_enrollment de
    on de.leaid = dd.leaid and de.school_year = dd.school_year
  where dd.state_location = p_state and dd.school_year = p_year
    and de.race = 99 and de.sex = 99
    and de.grade between -1 and 12
  group by de.grade
  having sum(greatest(de.enrollment, 0)) > 0

  union all

  select p_state, p_year, 'level', x.lvl, count(*)::bigint
  from (
    select case when sd.school_level in (1, 2, 3) then sd.school_level else 4 end as lvl
    from public.nces_district_directory dd
    join public.nces_school_directory sd
      on sd.leaid = dd.leaid and sd.school_year = dd.school_year
    where dd.state_location = p_state and dd.school_year = p_year
  ) x
  group by x.lvl;

  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.nces_refresh_state_rollup(text, int) from public, anon, authenticated;
grant execute on function public.nces_refresh_state_rollup(text, int) to service_role;

notify pgrst, 'reload schema';
