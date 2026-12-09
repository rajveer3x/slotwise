# SlotWise

SlotWise helps a university department publish a clash-free timetable and recover classes affected by faculty leave. The demo follows one schedule from draft and publication through leave, substitute consent, student notification, and confirmed delivery. SlotWise is a student project for Lovely Professional University. The records and scheduling policies are synthetic demo examples.

## Start a local demo

Use Node 24 from [.nvmrc](.nvmrc), npm, and Docker with Compose.

```sh
npm ci
cp .env.example .env
```

Edit the new `.env`. Set the same local PostgreSQL password in `POSTGRES_PASSWORD`, `DATABASE_URL`, and `TEST_DATABASE_URL`. Use a random `AUTH_SECRET` of at least 32 characters and a separate `DEMO_SEED_PASSWORD` of at least 12 characters. Keep the origin in `NEXTAUTH_URL` aligned with the app's port. If you already have another SlotWise database running, set `POSTGRES_PORT` and both database URLs to a free port such as 5434.

```sh
docker compose -p slotwise-presentation up -d --wait db
npm run db:migrate
npm run db:seed
npm run db:seed:scenario -- --prepare
npm run dev
```

Open the local origin configured in `NEXTAUTH_URL`, which defaults to [127.0.0.1:3000](http://127.0.0.1:3000). If you change the app port in `.env`, pass the same port to Next.js, for example `npm run dev -- --port 3001`.

The `--prepare` command prints the date to use for the live leave submission, publishes a starting timetable, and provides a separate ended class for delivery confirmation. It also prints a link to the expanded Computing timetable. Use that link to show all six sections and switch to the original CS101 date for the leave workflow. Running the scenario without `--prepare` also submits the demonstration leave request. Repeated seed runs preserve existing accounts, timetable changes, and leave decisions. Use a fresh demo database for an independent rehearsal.

The login screen offers synthetic account presets. Sign in with `DEMO_SEED_PASSWORD`. Verify the substitute's email from the candidate's displayed name and the [demo account reference](PRESENTATION_GUIDE.md#demo-accounts).

## What to show

The expanded fictional Computing dataset includes six teaching sections, 216 student memberships, 14 faculty, 10 courses, and nine rooms, including three labs. The expansion uses the normal generator and publication checks and preserves the original rehearsal week. The seed keeps existing account passwords and can be rerun.

- Coordinator or admin opens **Timetable → Edit timetable** to create or resume a weekly draft, drag classes or use the Move class form, and publish dated classes. **Generate timetable** starts a proposal.
- Staff and students browse scoped timetables. **Schedule changes** opens the inbox, and Room Finder uses the same published PostgreSQL reservations.
- Faculty opens **Make-up classes** to report an ended class as missed. A coordinator or admin opens the same page, picks a conflict-free weekday time and room, and publishes the replacement to the student timetable.
- A coordinator can offer two or three weekday placements through **Make-up polls**. The section representative saves a preference. The coordinator rechecks that option before publishing.
- A student or faculty member opens **Calendar feeds** to create, rotate, or revoke a private iCalendar link for their published timetable. In a local demo, open the copied feed in the browser to inspect the `.ics` response. A calendar service needs a reachable app URL to subscribe remotely.
- Faculty previews and submits leave. The HoD decides it. The coordinator ranks recovery options and requests substitute consent when required.
- Recovery publication records the new session, reservations, audit event, and student notification together.
- Faculty confirms an ended class. Classes Owed, Workload, and the recovery report show the resulting teaching figures.
- Authorized coordinators can preview and commit teaching-data CSV imports, then download a published timetable.

Follow the [20-minute presentation and viva guide](PRESENTATION_GUIDE.md) for the live route sequence, syllabus references, and member scripts.

## Verify the application

```sh
npm run lint
npm test
npm run build
npm run check:client-bundle
```

Integration and browser tests use a separate database named `slotwise_auth_test`. Create it once in the isolated presentation Compose project and check that `TEST_DATABASE_URL` points to it.

```sh
docker compose -p slotwise-presentation exec -T db createdb -U slotwise slotwise_auth_test
npm run db:test:migrate
npm run test:integration
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
```

Alternatively, install the Playwright-managed Chromium browser with `npx playwright install chromium` and run `npm run test:e2e`. Browser tests start the built app on port 3100.

The [project context](context/overview.md) explains the design and business rules. The [progress log](context/progress.md) records branch verification and the historical feature work.
