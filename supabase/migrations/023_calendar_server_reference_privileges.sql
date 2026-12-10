grant select on public.programs, public.school_years, public.calendar_types, public.activity_types, public.blocked_dates, public.requirements to service_role;
grant insert, update on public.programs to service_role;
notify pgrst, 'reload schema';
