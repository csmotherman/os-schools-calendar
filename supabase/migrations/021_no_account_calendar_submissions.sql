-- Additive storage for no-account calendar submissions.
-- Keep all existing calendar/reference/auth data until explicit cutover.
-- Vercel must perform authorization before using the server-only service role.
begin;

create table public.calendar_submissions (
  id uuid primary key default gen_random_uuid(),
  submitter_name text not null check (char_length(btrim(submitter_name)) between 1 and 200),
  program_id uuid not null references public.programs(id),
  school_year_id uuid not null references public.school_years(id),
  calendar_type_id uuid not null references public.calendar_types(id),
  start_date date not null,
  end_date date not null,
  session_weekdays smallint[] not null,
  days jsonb not null check (jsonb_typeof(days) = 'array'),
  status public.calendar_status not null default 'PENDING',
  edit_token_hash text not null check (edit_token_hash ~ '^[0-9a-f]{64}$'),
  review_notes text check (char_length(review_notes) <= 2000),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision >= 1),
  constraint submission_unique unique (program_id, school_year_id, calendar_type_id),
  constraint submission_date_range check (end_date - start_date between 0 and 370),
  constraint submission_status check (status in ('PENDING','APPROVED','CHANGES_REQUESTED')),
  constraint submission_review_consistency check (
    (status = 'PENDING' and reviewed_at is null and review_notes is null)
    or (status = 'APPROVED' and reviewed_at is not null)
    or (status = 'CHANGES_REQUESTED' and reviewed_at is not null and coalesce(btrim(review_notes),'') <> '')
  )
);
create index calendar_submissions_review_idx on public.calendar_submissions (status, submitted_at desc);

create table public.calendar_submission_history (
  id bigint generated always as identity primary key,
  submission_id uuid not null references public.calendar_submissions(id) on delete restrict,
  revision integer not null,
  status public.calendar_status not null,
  snapshot jsonb not null,
  recorded_at timestamptz not null default now()
);
create index calendar_submission_history_lookup_idx on public.calendar_submission_history (submission_id, id desc);

alter table public.calendar_submissions enable row level security;
alter table public.calendar_submission_history enable row level security;
revoke all on public.calendar_submissions, public.calendar_submission_history from public, anon, authenticated;
grant select, insert, update on public.calendar_submissions to service_role;
grant select, insert on public.calendar_submission_history to service_role;
grant usage, select on sequence public.calendar_submission_history_id_seq to service_role;

-- Validate canonical calendar snapshots against existing official configuration.
-- Days use {date:"YYYY-MM-DD", in_session:boolean, activity_type_ids:[uuid,...], notes:string}.
create function public.validate_calendar_submission() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  y public.school_years%rowtype;
  t public.calendar_types%rowtype;
  d jsonb;
  a jsonb;
  day_date date;
  expected date;
  in_session boolean;
  rule public.requirements%rowtype;
  actual integer;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'PENDING' or new.revision <> 1 then
      raise exception 'New submissions must be pending, revision 1';
    end if;
    new.submitted_at := now();
  else
    if (new.id,new.program_id,new.school_year_id,new.calendar_type_id)
       is distinct from (old.id,old.program_id,old.school_year_id,old.calendar_type_id) then
      raise exception 'Calendar identity cannot be changed';
    end if;
    if (new.days,new.start_date,new.end_date,new.session_weekdays,new.submitter_name)
       is distinct from (old.days,old.start_date,old.end_date,old.session_weekdays,old.submitter_name) then
      if old.status = 'PENDING' or new.status <> 'PENDING' then
        raise exception 'Only returned or approved calendars can be revised and resubmitted';
      end if;
      new.revision := old.revision + 1;
      new.submitted_at := now();
      new.review_notes := null;
      new.reviewed_at := null;
    elsif new.status is distinct from old.status then
      if old.status <> 'PENDING' and new.status = 'PENDING' then
        new.revision := old.revision + 1;
        new.submitted_at := now();
        new.review_notes := null;
        new.reviewed_at := null;
      elsif old.status = 'PENDING' and new.status in ('APPROVED','CHANGES_REQUESTED') then
        new.revision := old.revision;
        new.submitted_at := old.submitted_at;
        new.reviewed_at := now();
      else
        raise exception 'Invalid review transition';
      end if;
    else
      if (new.review_notes,new.reviewed_at) is distinct from (old.review_notes,old.reviewed_at) then
        raise exception 'Review metadata cannot change without a status transition';
      end if;
      new.revision := old.revision;
      new.submitted_at := old.submitted_at;
      -- Token rotation alone does not require revalidating historical calendar rules.
      new.updated_at := now();
      return new;
    end if;
  end if;

  -- Return for corrections even if new requirements make the calendar invalid.
  if new.status = 'CHANGES_REQUESTED' then
    new.updated_at := now();
    return new;
  end if;
  select * into y from public.school_years where id = new.school_year_id and active;
  if not found then raise exception 'Invalid school year'; end if;
  select * into t from public.calendar_types where id = new.calendar_type_id and active;
  if not found then raise exception 'Invalid calendar type'; end if;
  if not exists (select 1 from public.programs where id = new.program_id and active) then
    raise exception 'Invalid school/program';
  end if;
  if new.start_date < y.start_date or new.end_date > y.end_date or new.end_date < new.start_date
    or new.end_date - new.start_date > 370 then raise exception 'Invalid calendar range'; end if;
  if cardinality(new.session_weekdays) <> t.days_per_week or
    (select count(distinct w) from unnest(new.session_weekdays) as w where w between 0 and 6) <> t.days_per_week
    then raise exception 'Invalid normal session weekdays'; end if;
  if jsonb_typeof(new.days) is distinct from 'array' or
    jsonb_array_length(new.days) <> new.end_date - new.start_date + 1 then
    raise exception 'Calendar must contain every date exactly once'; end if;
  expected := new.start_date;
  for d in select value from jsonb_array_elements(new.days) loop
    if jsonb_typeof(d) is distinct from 'object'
      or jsonb_typeof(d->'date') is distinct from 'string'
      or d->>'date' is distinct from to_char(expected,'YYYY-MM-DD')
      or jsonb_typeof(d->'in_session') is distinct from 'boolean'
      or jsonb_typeof(d->'activity_type_ids') is distinct from 'array'
      or (d ? 'notes' and (jsonb_typeof(d->'notes') is distinct from 'string' or char_length(d->>'notes') > 1000))
      then raise exception 'Invalid or missing day %', expected; end if;
    day_date := expected;
    in_session := (d->>'in_session')::boolean;
    if exists (select 1 from public.blocked_dates b where b.school_year_id=new.school_year_id and b.date=day_date and b.active and
      (in_session or (b.restriction_type='NO_ACTIVITY' and jsonb_array_length(d->'activity_type_ids')>0))) then
      raise exception 'Blocked date %', day_date;
    end if;
    if jsonb_array_length(d->'activity_type_ids') <> (select count(distinct v) from jsonb_array_elements(d->'activity_type_ids') v) then
      raise exception 'Duplicate activity on %', day_date;
    end if;
    for a in select value from jsonb_array_elements(d->'activity_type_ids') loop
      if jsonb_typeof(a) is distinct from 'string' or not exists (
        select 1 from public.activity_types at where at.id::text = a #>> '{}' and at.active and
        ((in_session and at.allowed_when_in_session) or (not in_session and at.allowed_when_not_in_session))
      ) then raise exception 'Invalid activity on %', day_date; end if;
    end loop;
    expected := expected + 1;
  end loop;
  for rule in select * from public.requirements where school_year_id=new.school_year_id and calendar_type_id=new.calendar_type_id and active and severity='BLOCK' loop
    select count(*) into actual from jsonb_array_elements(new.days) dd where
      (rule.metric_type='SESSION_DAYS' and (dd->>'in_session')::boolean)
      or (rule.metric_type='ACTIVITY_DAYS' and dd->'activity_type_ids' @> jsonb_build_array(rule.activity_type_id::text));
    if (rule.minimum_count is not null and actual < rule.minimum_count)
      or (rule.maximum_count is not null and actual > rule.maximum_count) then
      raise exception 'Blocking calendar requirement % not met (actual %)', rule.id, actual;
    end if;
  end loop;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.validate_calendar_submission() from public, anon, authenticated;
grant execute on function public.validate_calendar_submission() to service_role;
create trigger calendar_submission_validate before insert or update on public.calendar_submissions
for each row execute function public.validate_calendar_submission();

create function public.record_calendar_submission_history() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='INSERT' or new.revision is distinct from old.revision or new.status is distinct from old.status then
    insert into public.calendar_submission_history(submission_id,revision,status,snapshot)
    values(new.id,new.revision,new.status,to_jsonb(new)-'edit_token_hash');
  end if;
  return new;
end;
$$;
revoke all on function public.record_calendar_submission_history() from public, anon, authenticated;
grant execute on function public.record_calendar_submission_history() to service_role;
create trigger calendar_submission_history_record after insert or update on public.calendar_submissions
for each row execute function public.record_calendar_submission_history();

commit;
