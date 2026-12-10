alter table public.profiles
  add column if not exists timezone text,
  add column if not exists daily_chores_reset_on date;

create extension if not exists pg_cron;

create or replace function public.reset_family_daily_chores()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  family record;
  local_today date;
begin
  for family in
    select p.id, p.timezone, p.daily_chores_reset_on
    from public.profiles as p
    where p.role = 'parent'
      and exists (
        select 1
        from pg_catalog.pg_timezone_names as tz
        where tz.name = p.timezone
      )
    for update
  loop
    local_today := (clock_timestamp() at time zone family.timezone)::date;

    if family.daily_chores_reset_on is null then
      update public.profiles
      set daily_chores_reset_on = local_today
      where id = family.id;
    elsif family.daily_chores_reset_on < local_today then
      update public.tasks
      set status = 'todo',
          photo_url = null,
          proof_note = '',
          submitted_at = null,
          feedback = ''
      where parent_id = family.id;

      update public.profiles
      set daily_chores_reset_on = local_today
      where id = family.id;
    end if;
  end loop;
end;
$$;

revoke all on function public.reset_family_daily_chores() from public, anon, authenticated;

do $$
declare
  existing_job_id bigint;
begin
  for existing_job_id in
    select jobid
    from cron.job
    where jobname = 'familyquest-daily-chore-reset'
  loop
    perform cron.unschedule(existing_job_id);
  end loop;

  perform cron.schedule(
    'familyquest-daily-chore-reset',
    '* * * * *',
    'select public.reset_family_daily_chores();'
  );
end;
$$;
