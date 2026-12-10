# Oakland Schools GSRP Calendar

Anonymous calendar submission and password-protected administration. Next.js uses Supabase exclusively as persistent storage; no program-user accounts, registration, or authentication are required.

## Workflow
- /: enter name, official program, school year, calendar type and normal weekdays; generate and customize a calendar and submit.
- Save the unique private status/edit link (fragment token, hash stored in database). Pending content is locked. Returned or approved calendars can be revised and resubmitted.
- /admin: shared administrator password, expiring signed HttpOnly cookie, review/approve/request changes, reset private links, manage school directory, CSV export.
- Existing school years, activity types, blocked dates and compliance rules come from Supabase. Configure official requirements and dates before production use.
- Historical account-based calendars remain in their original tables; reconcile and migrate them before final cutover. Shared password does not identify individual reviewers.

## Setup
Node 22; npm ci; npm run check; npm run dev.
Apply migrations 021 and 022 to the existing database (check whether already applied).
Configure these environment variables directly in the Vercel project, never in source:
- NEXT_PUBLIC_SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY (server-only)
- CALENDAR_ADMIN_PASSWORD (server-only)
- CALENDAR_SESSION_SECRET (random at least 32 chars, server-only)

No secrets are required for building; runtime needs all variables for full operation. Only backend routes use privileged keys. The current admin UI manages school names/active state; calendar rules, years and blocked dates can be administered in Supabase until settings UI is added. Do not expose the service role key. Test on preview with separate approved data before releasing. Daily free-tier health monitoring does not guarantee Supabase will never pause; arrange backups and reliable paid hosting for official production use.

Historical docs and migrations describe the legacy app. See docs/NO_ACCOUNT_STORAGE.md for new storage details.
