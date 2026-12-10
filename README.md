# Oakland Schools Calendar — offline workflow draft

This branch is a static Next.js export prototype. It has no Supabase integration, user accounts, application server, or shared storage. The existing production implementation remains on main until reviewed.

- / — anonymous creation using the existing 177-program directory, four calendar types, date range, session weekdays, day activities/notes and live counts.
- /admin/ — local file review demonstration. Import pending JSON files, review, export a local approval or changes-requested file. No secure admin gate exists in a static browser-only website; no credential is committed.
- Submitters must transfer the downloaded file using an approved school channel. No automatic submission, shared pending queue, official authorization, durable audit, duplicate enforcement across devices, or status synchronization exists.
- District blocked dates and configured requirements need an approved authoritative configuration before use. School year boundaries are assumed July 1–June 30 for this prototype.
- Do not deploy as an official approval system. A real shared workflow requires an approved storage/authorization service or a manual handoff and separately controlled review environment. Existing data must be exported/migrated before retiring the previous system.

Run npm install, npm run check, and npm run dev. npm run build produces static files in out/. Serve that directory with any static web host. The existing docs/ directory contains historical design documentation for the previous implementation.
