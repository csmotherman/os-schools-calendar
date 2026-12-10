begin;
create table public.calendar_request_limits (
  bucket text primary key,
  window_start timestamptz not null,
  hits integer not null check(hits>0)
);
alter table public.calendar_request_limits enable row level security;
revoke all on public.calendar_request_limits from public, anon, authenticated;
grant select,insert,update,delete on public.calendar_request_limits to service_role;
create function public.calendar_rate_limit(p_bucket text,p_limit integer,p_seconds integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer; ts timestamptz := now();
begin
 if char_length(p_bucket)>160 or p_limit not between 1 and 1000 or p_seconds not between 1 and 86400 then raise exception 'Invalid rate limit'; end if;
 delete from public.calendar_request_limits where window_start<ts-interval '2 days';
 insert into public.calendar_request_limits(bucket,window_start,hits) values(p_bucket,ts,1)
 on conflict(bucket) do update set
 window_start=case when public.calendar_request_limits.window_start<=ts-make_interval(secs=>p_seconds) then ts else public.calendar_request_limits.window_start end,
 hits=case when public.calendar_request_limits.window_start<=ts-make_interval(secs=>p_seconds) then 1 else least(public.calendar_request_limits.hits+1,1000000) end
 returning hits into n;
 return n<=p_limit;
end;
$$;
revoke all on function public.calendar_rate_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.calendar_rate_limit(text,integer,integer) to service_role;
commit;
