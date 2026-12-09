# SlotWise presentation and code viva

**20 minutes · three presenters · React and INT257 Modern Web Application Development**

## Project overview

A department needs to keep its timetable accurate when a teacher is on leave or a class is missed. A spreadsheet can list classes, but staff still have to check teacher, section, and room availability, arrange cover, notify students, and track whether the teaching took place. SlotWise keeps those steps in one academic workflow.

Our objectives are to prevent resource overlaps, show why a recovery option is eligible, enforce each role's authority, publish the change consistently, and count the required teaching only once. The demo uses project-authored fictional accounts, rooms, and classes. Authentication, scheduling, validation, authorization, and PostgreSQL writes run normally.

### Architecture

```text
Request → Next.js route or layout → server service → Prisma → PostgreSQL
Interaction → React Client Component → Server Action or HTTP Route Handler
                                     → Zod → role and scope checks → service
                                             → pure scheduling rules
                                             → database transaction for writes
```

Next.js renders the initial view. React controls interaction and feedback. The database is the shared source for published assignments, room reservations, notices, and delivery records. A repeatable-read transaction gives a preview or room query a consistent snapshot. A scheduling write validates again before it commits.

| Technology | Why we use it |
| --- | --- |
| JavaScript and JSX | The same language describes React components, Next.js server code, seeds, and tests. ES modules share code across those entry points. |
| React 19 | State, events, composition, effects with cleanup, and optimistic inbox feedback. |
| Next.js 16 App Router | Page and API routes, layouts, static and request-time rendering, Server Actions, path revalidation, and a production build in one app. |
| Tailwind CSS, CSS, and Lucide | Shared visual tokens, responsive utilities, and consistent buttons, inputs, and cards without a large UI framework. |
| Zod | Runtime validation of browser inputs, dates, API query strings, and mutation shapes. |
| NextAuth and Argon2 | Credentials sign-in, signed session handling, and password hashing. Database queries check active account and current permissions. |
| Prisma and PostgreSQL | Relational queries and transactions. PostgreSQL constraints protect reservations and delivery credit when requests race. |
| iCalendar and `ical-generator` | Standard calendar data for published classes. The feed creates calendar events with stable UIDs and includes revisions and cancellations. |
| Vitest, Node test runner, and Playwright | Pure and component tests, real-database integration tests, and browser tests against the production build. |

### Features

| Feature | How it works |
| --- | --- |
| Role-based login and workspace | Admin, coordinator, HoD, faculty, and student have different actions and scopes. Admin account activation changes access. The protected layout checks the session and uses one shared navigation shell. |
| Master data | Managers edit faculty, courses, qualifications, availability, sections, memberships, rooms, teaching slots, semesters, holidays, and allocations. Linked records are archived and can be restored. |
| Timetables | A weekly draft is editable through drag or keyboard controls. Conflict feedback explains which resource overlaps and proposes valid repairs. Preview shows dated changes. Publication materializes them into active classes and reservations. Managers can also generate a bounded proposal and open it as a draft. |
| Room Finder | The server supplies an initial snapshot. A date/period check fetches scoped JSON. A room is reserved when its published reservation overlaps the requested interval. A room detail shows bookings for one date without exposing the class identities behind them. |
| Leave and impact | An assigned faculty member previews affected future classes over inclusive dates and submits a request. The HoD can approve or reject. Approval cancels affected assignments and releases their reservations while keeping the teaching obligation. |
| Recovery and cover | The coordinator reviews ranked suggestions and their reasons. Available tiers cover substitute, swap, weekday make-up, permitted online, and Saturday exception. The main demo uses a substitute. Exact consent is required for that assignment and HoD approval where Saturday policy applies. |
| Make-up polls | The coordinator offers two or three weekday placements for an affected class. The designated section representative can cast or replace one preference before the deadline. The coordinator closes the poll and rechecks the preference before saving and publishing a draft. |
| Personal calendar feeds | Students subscribe to their section and faculty subscribe to their own teaching schedule. The private iCalendar link reads the published timetable. The owner can rotate or revoke the link. The calendar client chooses when to refresh. |
| Recovery publication | The coordinator previews before and after and commits a selected valid subset. The service checks freshness, scope, eligibility, consent, and conflicts. Replacements, reservations, audit, notices, and repeat-request receipt commit together. |
| Student timetable and inbox | Section membership limits the timetable. Recipient scope limits notifications. Students can acknowledge a schedule change and follow its link to the current timetable. Read status can update optimistically and then reconcile with the server. |
| Delivery and reports | Assigned faculty confirms an ended class as held or not held. Authorized coordinator corrections record a reason. Classes Owed counts earned minutes by obligation. Workload shows planned and delivered teaching. The recovery report and audit make changes traceable. |
| CSV | Managers get templates, upload records, preview row-level errors, and commit valid input. A published timetable can be exported. This is an optional viva example if time remains. |

### Files and data model

| Path | Responsibility |
| --- | --- |
| [src/app](src/app) | App Router pages, nested paths, static landing, protected layout, loading/error, and API handlers. |
| [src/components](src/components) | Shared shell, branding, Button and Input. |
| [src/features](src/features) | Interactive JSX, feature schemas, and Server Actions. |
| [src/domain](src/domain) | Pure timetable interval rules, recovery ranking, and ledger math. |
| [src/server](src/server) | Server-only session, authorization, database connection, and service functions. |
| [prisma/schema.prisma](prisma/schema.prisma) and [prisma/migrations](prisma/migrations) | Relationships, indexes, foreign keys, and SQL constraints. |
| [prisma/demo-fixtures.js](prisma/demo-fixtures.js), [prisma/demo-presentation.js](prisma/demo-presentation.js), and [prisma/demo-scenario.js](prisma/demo-scenario.js) | Synthetic baseline data, expanded timetable, future leave example, and an ended class for delivery. |
| [tests](tests) | Unit, PostgreSQL integration, and production-build browser checks. |

Draw these relationships on the board:

```text
Department → User → Faculty or SectionMembership
Semester → TimetableVersion → TimetableEntry → ClassOccurrence → ResourceReservation
                                     CourseAllocation → TeachingObligation ↑
LeaveRequest → ResolutionPlan / ResolutionItem → SubstitutionRequest
SchedulePublication → revised ClassOccurrence + Notification + AuditEvent
TeachingObligation → DeliveryRecord
TeachingObligation → MakeupPoll → MakeupPollOption / PollVote
User → CalendarSubscription → published ClassOccurrence feed
```

A weekly entry is the recurring instruction. A dated occurrence is one scheduling instance with a start, end, room, and assignee. An obligation is the amount of teaching owed and survives a move. A reservation is the actual resource claim. Delivery is a separate outcome.

## Demo setup

Start with the [README setup](README.md#start-a-local-demo). Run `npm run db:seed:scenario -- --prepare` and note the printed leave date, course, section, and time. The prepared scenario on 9 December printed **11 December 2026, CS101, S1, 10:00–11:00, R1** and created a separate ended 60-minute CS101 class. The rehearsal’s top-ranked recipient was **Demo faculty5**. Confirm the board’s displayed recipient if you change the timetable or prepare a new database.

For the opening view, use the seed command's **Expanded week (all sections)** link. The current demo shows **80 lectures and labs across all six sections** in the week of **14 December 2026**, with **216 student memberships, 14 faculty, 10 courses, and nine rooms** in Computing. Show All sections briefly, switch to one section, then open Room Finder on the same week to show actual reservations. Switch back to the printed **11 December CS101** date for the existing leave and cover rehearsal.

Open separate browser profiles or Playwright-style contexts for coordinator, requesting faculty, HoD, invited substitute, and student. Use the password from the local `DEMO_SEED_PASSWORD` setting. Keep the terminal with the prepared date available. Hide local environment values while sharing the screen.

### Demo accounts

| Role | Seeded email |
| --- | --- |
| Administrator | `admin@demo.slotwise.test` |
| Coordinator | `coordinator@demo.slotwise.test` |
| HoD | `hod@demo.slotwise.test` |
| Requesting faculty | `faculty@demo.slotwise.test` |
| Rehearsed substitute | `faculty5@demo-computing.slotwise.test` |
| Additional faculty | `faculty2@demo-computing.slotwise.test` through `faculty6@demo-computing.slotwise.test`, using the exact invitee shown on the board |
| Section S1 student and representative | `student@demo.slotwise.test` |
| Additional Section S3 student | `s3-01@demo-computing.slotwise.test` · use for the expanded-week section scope demo |

### Live run order

1. **Coordinator · Timetable.** Open the seeded published week and show a section view. Click **Edit timetable** above the weekly grid. Create or open a rehearsal draft effective on a future date. In the current Computing demo, open the S1 draft and drag **Friday 10:00 CS101** to **Thursday 13:00**, which contains **CS103**. The app reports both a section and a room clash. Read the conflicts and apply a valid suggestion. Preview the dated result. The starting timetable is already published, so the live leave scenario can continue from the known original class. If you publish the edited draft, choose a later effective date and recheck the printed date's leave preview before the presentation.
2. **Coordinator · Room Finder.** Select the printed leave date. Check the appropriate teaching period and find R1 in the list. Open its detail and point to the reservation. Explain the link from published timetable to occupancy.
3. **Requesting faculty · Leave & impact.** Put the same printed date in both inclusive fields. Preview impact, point to the class and minutes, then submit. Use an ordinary synthetic reason. Open the request link in the HoD profile.
4. **HoD · Leave & impact.** Review the request and approve it. Explain the effect on the future occurrence and the continuing teaching obligation.
5. **Coordinator · Class recovery.** Open the approved request, select an eligible substitute, and save the draft. Show the candidate's qualification and score details. Send the exact cover invitation. Use the candidate's name to choose the correct seeded login.
6. **Invited faculty · Cover & exceptions.** Open the invitation and accept it. Point out the pending-publication status.
7. **Coordinator · Class recovery.** Reload the board, open **Preview selected changes**, review before/after and publish. Show the resulting success message.
8. **Student · Notifications and timetable.** Open the new recovery notification, acknowledge it, and follow **Open current timetable**. Refresh to demonstrate persistence. Show the new assignee or class placement for S1.
9. **Requesting faculty · Class delivery.** Open the separate ended CS101 row. Select **Held** and confirm. In the coordinator profile, show **Reports → Classes owed**, then the relevant confirmation and publication in **Audit**.
10. **Close.** Show the successful production-build route output and the test results. Leave the CSV preview, generator controls, and Saturday approval for questions if time is tight.

### Optional demos after the main walkthrough

1. **Make-up poll · about 3 minutes.** Use the ended CS101 in a separate rehearsal database, or substitute this for the **Held** confirmation in the live run. As the assigned faculty member, open **Make-up classes → Report missed class**. As the coordinator, open that page and choose the missed CS101. Under **Offer a representative poll**, select two weekday options and set a deadline a few minutes ahead in Asia/Kolkata time, before both options start. In the S1 representative’s **Make-up polls**, choose an option and save it. Reload the coordinator’s poll, close it, and choose **Review in Class recovery → Check preferred option**. Save, preview, and publish the draft. The student’s notification leads to the weekday make-up on their timetable. The confirmed preference alone leaves reservations unchanged.
2. **Personal calendar · about 1 minute.** As the S1 student or the assigned faculty member, open **Calendar feeds → Create subscription**. Open the copied address in a separate browser window to read or download the iCalendar response. Point to a published course, date, and room. Return to SlotWise, revoke the link, and reopen the old address to show that it is unavailable. Keep the URL off any recording or slides. Remote calendar subscriptions require the app to be reachable from the calendar service, and refresh timing depends on that service.

Rehearse with a fresh demo database if you need an untouched state again. A second run against the same records preserves the result of the first run. If a live mutation is slow, use the waiting state to describe the server checks. If a stale preview is rejected, recompute or preview again and continue.

## Team ownership and timing

| Presenter | Time | Implementation and rehearsal ownership | Evidence to prepare |
| --- | --- | --- | --- |
| Member 1 | **00:00–06:40** | Timetable, Room Finder, route and component walkthrough | Conflict repair, room filter and detail, interval test, calendar link demo |
| Member 2 | **06:40–13:20** | Leave form, approval, candidate ranking, exact cover consent | One affected class, one rejected option, one accepted invitation, poll demo |
| Member 3 | **13:20–20:00** | Atomic publication, student inbox, delivery and production checks | Committed replacement, acknowledgement, earned minutes, verified build, calendar event revisions |

Use actual names and contributions when rehearsing. The repository records the original Computing workflows under `rajveer3x` and CampusFlow work under `aditya24ks` / `Aditya kumar Singh`. Use the team’s own record for the third member and for other work of design, implementation, testing, integration, and presentation work to fill in that part. Everyone should be able to point to code they personally reviewed and a flow they personally rehearsed.

## Speaking scripts and code walkthroughs

### Member 1 · Timetable and room availability

**00:00–01:25 · Problem and architecture.** “A timetable change affects a section, a room, and a teacher at the same time. SlotWise gives the coordinator one place to check all of them. We use fictional data, and each of the following actions runs against PostgreSQL. The public landing is prerendered. Signing in opens a protected layout that looks up the current user.”

**01:25–04:30 · Draft and conflict.** “This is the coordinator’s weekly timetable. The browser holds the selected placement in state. When I try to put a class here, the server checks the proposed interval against other classes. The conflict shows what overlaps. Applying a proposed repair updates the draft. Preview expands recurring entries into dated classes and skips holidays. A published occurrence owns actual reservations.”

**04:30–06:40 · Rooms and handoff.** “I’ll switch to Room Finder and check the period used by our CS101 class. React makes the Fetch request after I apply the filter. The response tells us which rooms are reserved in that interval. Opening a room uses a parameterized URL and hands me the booking times. We’ll use this published CS101 class for the next step.”

Open [timetable.js line 7](src/domain/scheduling/timetable.js#L7):

```js
export function overlaps(a, b) {
  return a.startMinute < b.endMinute && b.startMinute < a.endMinute;
}
```

- Each comparison asks whether one interval starts before the other ends. Both must hold.
- At an exact shared boundary, one comparison is false. A 09:00–10:00 class and a 10:00–11:00 class can use the same room.
- The database implements the same half-open interval rule independently through the [reservation exclusion constraint](prisma/migrations/20261113010000_timetable/migration.sql#L230).

Open [room-finder-workspace.jsx line 18](src/features/rooms/room-finder-workspace.jsx#L18). Explain the request dependency, `AbortController`, `response.ok`, and state updates. Then show [rooms.js line 20](src/server/services/rooms.js#L20), where the same interval test becomes Prisma timestamp predicates. Keep the raw SQL explanation to one sentence.

### Member 2 · Leave, ranking, and consent

**06:40–08:55 · Preview and submission.** “I’m signed in as the assigned faculty member. I enter the same date in both fields because leave dates are inclusive. Preview lists the affected class and teaching minutes. It reads the current schedule without committing a leave or cancelling a class. Submitting creates a pending request. The private reason stays with authorized staff.”

**08:55–10:25 · HoD decision.** “This is a different account with HoD permission. Approval checks the current classes again. It cancels the original assignment and releases that slot. The required CS101 teaching is still owed.”

**10:25–13:20 · Recommendation and acceptance.** “The coordinator sees eligible candidates and the constraints that rejected other choices. Our substitute is qualified for the course, is available, and has no timetable conflict. We rank candidates with the same input consistently. I save the selection and send the invitation. Only the faculty member named in this invitation can accept it. We have consent at this point. Member 3 will turn it into a published class.”

Open [leave/schema.js line 10](src/features/leave/schema.js#L10):

```js
export const leaveDates = z.object({ semesterId: id, startDate: date, endDate: date }).strict();
```

- `z.object` describes the allowed fields. `.strict()` rejects keys outside the schema.
- The date parser checks the format and round-trips the date through ISO to detect impossible calendar dates.
- The service checks actor, semester, inclusive range, current date, and affected rows. The schema handles shape and calendar validity first.
- The command union uses `operation` to choose the expected fields. A submit carries dates. An approval carries a request ID and expected version.
- [readLeaveImpact](src/server/services/leave.js#L126) runs in a read transaction and calls the same domain estimation used for recovery. [resolveBatch](src/domain/resolution/engine.js#L149) handles ranked alternatives across the affected set. [assertExactConsent](src/server/services/consent-store.js#L142) verifies the precise assignee and assignment during publication.

### Member 3 · Commit, student view, and delivery

**13:20–15:50 · Publication.** “The before/after preview shows the old teaching assignment and the substitute’s new assignment. The server recomputes the result when I publish. If another coordinator changed the schedule, our preview fingerprint changes and the operation stops. The commitment creates the replacement and reservations, updates the semester revision, and records the notification and audit together.”

**15:50–17:30 · Student and acknowledgement.** “The S1 student opens the change from their inbox and sees the new assignee in their published timetable. Acknowledgement is saved for that student and survives refresh. The student view gets only the section’s timetable and relevant notification data.”

**17:30–19:10 · Delivery.** “This is a separate class that already ended. I can confirm it as Held. The ledger now reflects its credited minutes. The newly recovered class is still in the future, so it stays in the planned column. Keeping a stable obligation lets us move teaching without counting it twice.”

**19:10–20:00 · Verification.** “We ran unit tests for rules and React behavior, PostgreSQL tests for permission and concurrency, and Chrome tests against the production build. The live app, the database checks, and the demo all use the same service rules.”

Open [publications.js line 288](src/server/services/publications.js#L288):

```js
if (command.previewFingerprint !== preview.fingerprint)
  throw new ScheduleError(
    "STALE_VERSION",
    "This preview changed or is missing. Preview again and review before publishing.",
  );
if (preview.blockers.length) throw new ScheduleError("CONFLICT", preview.blockers.join(" "));
```

- `command.previewFingerprint` is the identifier sent with the user's reviewed preview.
- `preview.fingerprint` is rebuilt inside the transaction from the current state and exact candidate and consent data.
- A mismatch forces a new preview. A current preview can still contain a blocker, such as a conflict or missing consent.
- The [retry receipt](src/server/services/publications.js#L264) is checked after scope and before re-evaluating the preview. A successfully committed retry returns the first result.
- [ledgerMinutes](src/domain/delivery/ledger.js#L2) deduplicates by obligation and credits the current Held record. The [database unique index](prisma/migrations/20261114040000_delivery_ledger/migration.sql#L48) independently prevents two current Held records for one obligation.

## React syllabus mapping

| Unit and topic | Current code | What, why, and how to explain |
| --- | --- | --- |
| I · JavaScript and tooling | [Room service line 51](src/server/services/rooms.js#L51), [ledger line 6](src/domain/delivery/ledger.js#L6), [shell line 1](src/components/app-shell.jsx#L1) | ES modules group related features. `.map()`, arrow functions, object spread, and a Set build view models. `const` fixes a binding. Creating a new object or Set gives React a distinct reference. Spread copies one level. Nested state still needs an explicit nested copy. Next.js builds the application. Vitest uses Vite-based test tooling. |
| II · Component design, Tailwind, responsive and accessible UI | [Button line 4](src/components/ui/button.jsx#L4), [Room Finder line 51](src/features/rooms/room-finder-workspace.jsx#L51), [theme line 1](src/app/globals.css#L1) | Shared controls take props. A parent coordinates filters and the list. JSX conditionally displays loading, errors, or results. Tailwind and CSS support responsive grids, visual focus, semantic list markup, and visible control labels. |
| III · State, events, effects, ref, and Context | [Room Finder effect line 18](src/features/rooms/room-finder-workspace.jsx#L18), [form feedback context line 3](src/features/master-data/components/feedback.jsx#L3), [login ref line 20](src/features/auth/components/login-form.jsx#L20), [timetable command hook line 19](src/features/timetable/components.jsx#L19) | State changes cause React to render again. An event records the request; an effect synchronizes it with the server; cleanup aborts stale work. Derived counts come from the current data. A ref stores a DOM handle or in-flight information without requesting a render. Context shares feedback within the master-data workspace. |
| IV · Forms and Zod | [Sign-in submission line 27](src/features/auth/components/login-form.jsx#L27), [leave schema line 10](src/features/leave/schema.js#L10), [CSV upload line 175](src/features/csv/workspace.jsx#L175) | Email is controlled by React state. The password remains in the DOM and is read with FormData. Inputs and validation messages have labels. Zod provides a runtime command shape and clear rejection at the server boundary. |
| V · Client/server communication and routing | [Room Fetch line 24](src/features/rooms/room-finder-workspace.jsx#L24), [HTTP GET line 5](src/app/api/rooms/route.js#L5), [timetable query line 19](src/app/(app)/timetable/page.jsx#L19), [dynamic room route line 8](src/app/(app)/dashboard/rooms/[roomNumber]/page.jsx#L8) | A client component fetches JSON and tracks pending, success, error, and empty states. A timetable query parameter identifies the week or resource. A route parameter identifies one room. The protected layout and Proxy apply across routes. |
| VI · State boundaries, debugging, and deployment | [Feedback provider line 4](src/features/master-data/components/feedback.jsx#L4), [production scripts](package.json), [browser trace configuration](playwright.config.js), [five-role test line 37](tests/e2e/mvp-demo.spec.js#L37) | Filter input is local state, form feedback is shared UI state, and schedule records are server state. Playwright traces help diagnose a failure. Build and start use runtime configuration supplied through environment variables. |

**Discussion topics.** Explain React reconciliation, render/commit, batching, SPA navigation versus a full document load, referential equality, and the React DevTools Profiler using the app's behavior. Axios, React Query, Redux Toolkit, Zustand, and standalone Vite are syllabus alternatives. The project has no need for these additional app libraries. Add memoization only when a measured calculation or render warrants it.

## INT257 Next.js syllabus mapping

| Unit and topic | Current code | What, why, and how to explain |
| --- | --- | --- |
| I · App Router, layout, routing and boundaries | [Root layout line 7](src/app/layout.jsx#L7), [protected layout line 4](src/app/(app)/layout.jsx#L4), [dynamic room line 8](src/app/(app)/dashboard/rooms/[roomNumber]/page.jsx#L8), [loading](src/app/(app)/loading.jsx), [error](src/app/(app)/error.jsx) | Route files and folders give URLs. The `(app)` group applies authentication and the shell without adding its name to the URL. `[roomNumber]` supplies a parameter. Loading and error boundaries handle the segment's pending and failed reads. |
| II · Rendering, fetch, freshness | [Landing line 71](src/app/page.jsx#L71), [force-dynamic line 3](src/app/(app)/layout.jsx#L3), [room page line 7](src/app/(app)/dashboard/rooms/page.jsx#L7), [effect line 18](src/features/rooms/room-finder-workspace.jsx#L18), [leave revalidation line 7](src/features/leave/actions.js#L7) | The landing is static. Session-dependent reads render on request. Initial room data comes from a Server Component; interaction uses browser Fetch. Authenticated room responses are private and `no-store`. A successful mutation revalidates affected route paths. |
| III · HTTP handlers, Server Actions, upload and optimistic UI | [room API line 5](src/app/api/rooms/route.js#L5), [generation API](src/app/api/timetable/generate/route.js), [leave actions line 1](src/features/leave/actions.js#L1), [CSV workspace line 55](src/features/csv/workspace.jsx#L55), [optimistic inbox line 31](src/features/notifications/components.jsx#L31) | The read endpoint uses GET and the generator uses POST. The NextAuth catch-all handles dynamic sign-in and session subpaths. The leave form invokes a Server Action. A CSV file is placed in FormData for preview and commit. Only low-risk read state updates optimistically. Scheduling results await the server confirmation. |
| IV · Sessions, authorization, ORM, data and environment | [session line 14](src/server/auth/session.js#L14), [role check line 3](src/server/auth/permissions.js#L3), [database module](src/server/db.js), [master-data mutation line 185](src/server/services/master-data.js#L185), [environment example](.env.example) | A protected session identifies the account. Services recheck active status, current role, department, and ownership. Prisma reads related rows and runs mutations in PostgreSQL. The connection string and secrets come from server-only environment settings. |
| V · Metadata, performance, and production | [metadata line 2](src/app/layout.jsx#L2), [scripts](package.json), [client bundle check](scripts/check-client-bundle.mjs) | Metadata sets the site title and description. The app uses route-level code splitting, a static public entry, and small client interaction components. Build and start reproduce the production code locally. Bundle inspection checks for database or configured secret markers. |
| VI · Proxy, architecture, and testing | [Proxy line 6](src/proxy.js#L6), [resource exclusion constraint line 230](prisma/migrations/20261113010000_timetable/migration.sql#L230), [real PostgreSQL timetable tests](tests/integration/timetable.test.js), [Chrome five-role test line 37](tests/e2e/mvp-demo.spec.js#L37) | Proxy performs an early session check. Route layout and services enforce access again. Pure rules, SQL constraints, and the browser suite give three different ways to test behavior. |

**Discussion topics.** ISR refreshes public prerendered content on a revalidation schedule. Private timetable data uses request-time rendering. Parallel and intercepting routes, Edge Runtime, and locale routing were explored in the original project. Image optimization with `next/image`, explicit lazy loading, hosted monitoring, and a verified hosted deployment are outside this local presentation scope.

### Additional walkthroughs for the viva

**Make-up poll.** A controlled radio button updates `position` in [PollCard, line 127](src/features/makeup-polls/components.jsx#L127). The submit handler sends the selected position through the [Server Action, line 4](src/features/makeup-polls/actions.js#L4). The [Zod command schema, line 4](src/features/makeup-polls/schema.js#L4) uses `operation` to select the validation rules; opening requires two or three distinct candidates, while voting requires a position. The service checks the current representative and deadline in its transaction. The saved preference comes back to the recovery board for validation against the current schedule.

```jsx
checked={current === o.position}
onChange={() => setPosition(o.position)}
```

**Calendar feed.** The [dynamic GET handler, line 9](src/app/api/calendar/[key]/route.js#L9) awaits the App Router route parameter and calls the server service. The [feed service, line 166](src/server/services/calendar-feeds.js#L166) looks up the hashed key, checks the owner's current scope, and reads published classes. `Content-Type: text/calendar` tells the consumer how to parse the body. The feed returns `private, no-store` to keep it out of shared caches. The teaching obligation is the durable event ID across moves.

```js
const calendar = await readCalendarFeed((await params).key);
if (calendar === null) return new Response("Calendar unavailable.", { status: 404, headers });
```

## Viva questions and answers

### Member 1 · React, navigation, timetable, and rooms

1. **Why use a component for Button?** The shared component owns styling and default button behavior. Its callers pass props such as variant, type, disabled state, label, and handler.
2. **What makes the email controlled?** The field takes its value from state and calls the setter on change. The password input keeps its value in the browser until FormData reads it.
3. **What happens when you call `setSlotId`?** React schedules a render. The current event handler still sees the state snapshot of its current render.
4. **Why derive `freeCount` instead of storing it?** It depends entirely on the returned room list. Computing it from that list avoids two values getting out of sync.
5. **Why use a Set for booked room IDs?** Each room can then be checked for membership directly. The resulting array is a new view model with an `isFree` value for each room.
6. **Why does the effect depend on `request`?** Submitting a new query is the event that should trigger network synchronization. Updating the displayed result leaves that query reference alone, so it does not trigger another fetch.
7. **What does the cleanup do line by line?** It calls `controller.abort()`. Fetch receives the controller's signal. The catch/finally conditions check that signal so a cancelled request leaves the current view alone.
8. **What is the difference between `params` and `searchParams`?** The room code comes from a path segment such as `/dashboard/rooms/R1`. The date can be a query value such as `?date=2026-12-11`.
9. **Why can back-to-back classes use one room?** Intervals are half-open. A start at the previous ending minute makes the strict overlap comparison false. PostgreSQL uses the same `[)` boundary.
10. **How does generation differ from publication?** The bounded search creates a candidate weekly proposal. Import creates a draft. Publication checks completeness, scope, dated clashes, and freshness before reserving anything.
11. **What would you inspect in React DevTools?** Which state or props changed, where the room filter is rendered, and whether a costly path re-renders often enough to justify measurement or memoization.

### Member 2 · Validation, authorization, leave, and recovery

12. **Why use Zod with JavaScript?** It checks real values at runtime, including inputs supplied outside the UI, and returns structured errors.
13. **What does `safeParse` return?** A success flag with parsed data or validation errors. `parse` throws when the input is invalid, which the service can translate into feedback.
14. **Why check the date twice?** Format and calendar validation establish a real date. The service checks business rules such as a future range inside the selected term and an authorized requesting faculty member.
15. **Why is the preview read-only?** A user can compare dates or candidates freely. The real mutation can then check current state and persist only the reviewed operation.
16. **What survives leave approval?** The original history and required teaching obligation remain. Active scheduling status and reservations change.
17. **How do you protect private reasons?** Server reads restrict access by actor. Student timetable and notification view models select only schedule fields relevant to the student.
18. **Why is the ranking deterministic?** It evaluates the same candidates and hard constraints for the same snapshot. The sorting uses explicit scores and stable tie-breaks. The search result can report that its search limit was reached.
19. **What qualifies as a hard constraint?** The department policy, capacity and room suitability, teacher qualification, configured availability, and time/resource conflicts must pass. A favorable score cannot compensate for a failed constraint.
20. **Why require exact consent?** The invitation identifies the precise teacher, class, and proposed assignment. Changing relevant fields can invalidate acceptance. Server checks use the current record and assignment when publishing.
21. **Can someone bypass the sidebar and approve through an action?** The action resolves session identity and the service checks current role and scope. The sidebar is navigation. It is not the authorization boundary.
22. **How does the application handle an unresolved class?** It exposes the reason or search limit and leaves the obligation open for a coordinator to review.

### Member 3 · Publication, delivery, and verification

23. **What is atomic about publication?** The new occurrence, reservations, status changes, semester revision, audit event, notification rows, and retry receipt are one transaction. A failure rolls back the whole batch.
24. **How can two coordinators see the same preview?** They can read the same revision. A departmental lock and fresh validation serialize publication. The later attempt can receive a stale-preview or conflict result.
25. **Why store a request ID?** A successful write can commit even if the response was lost. A retry bound to the same actor and payload can return the original success safely.
26. **How do you handle a stale preview?** Return a clear message asking the coordinator to compute a fresh before/after view. A refreshed fingerprint identifies the newly reviewed result.
27. **When is optimistic UI appropriate here?** Marking an inbox item read is easy to reconcile if a request fails. A schedule affects multiple people and resources, so the UI waits for the real commit.
28. **What does `new Set([...ids, id])` do?** Spread creates an array of existing IDs plus the requested ID. The new Set deduplicates it and leaves the prior state intact.
29. **How many credits does a substitute create?** One obligation still exists. Its replacement occurrence can earn qualifying Held credit after it ends. Publication by itself earns zero.
30. **What happens if somebody confirms delivery twice?** The service checks the existing record and returns the existing credit. The partial unique index prevents competing current Held credits for the obligation.
31. **What is the difference between schedule status and delivery status?** Schedule status says whether an assignment is active or cancelled. Delivery status says whether it is pending, held, or not held.
32. **How do you prove the full workflow?** A browser test uses separate real accounts and verifies the published row, student notice and acknowledgement, privacy, audit trail, and ledger conditions. Integration verifies overlap protection, retries, and transaction boundaries.
33. **What does the production route table show?** The landing is prerendered, while session-dependent routes render on demand. Chrome runs against the built app through `next start`.
34. **Where do credentials and database secrets live?** Environment variables feed server-only modules. The repository contains a placeholder example. The client receives permitted view models and never needs the database connection string.
35. **What would change in a real university deployment?** Verify institutional policies and access, provision protected credentials and database backups, configure monitoring, and run the same workflow against the selected host before claiming deployment.

36. **Why does closing a poll leave the timetable unchanged?** The vote records a preference. The coordinator still needs to recheck availability, save a draft, preview it, and publish it in the scheduling transaction.
37. **How does the calendar link work without a signed-in browser?** Its random key acts as the credential. The database stores a hash. Each read checks that the link is active and the account still has access to that section or teaching schedule. Rotation or revocation invalidates the old key.

## Results to cite

- On Node 24.22.3, the fresh dependency installation, Prisma generation, schema validation, migration of both presentation and test databases, and production build succeeded. The app emitted static landing/sign-in and request-time protected routes.
- The final production build passed lint and the bundle check. The complete run passed **60 unit tests**, **139 PostgreSQL integration tests**, and **104 Chrome browser tests** on Node 24.22.3. The bundle check scanned 54 client bundles.
- The Room Finder regression covers draft versus published data, adjacent periods, invalid period parameters, identity-safe room details, and unauthenticated access. The full end-to-end test covers coordinator, requesting faculty, HoD, substitute, and student.
- Via the prepared dataset, Chrome checked real sign-in, one affected CS101 class, an ended delivery row, an occupied room, the S1 timetable, and student denial on audit. A separate seeded Chrome rehearsal completed leave approval, exact Faculty 5 consent, recovery publication, the student acknowledgement, and 60 minutes of Held delivery. The local demo database retains its prepared state for the presentation. Room Finder passed axe and horizontal overflow checks at 390, 768, and 1440 px.
- A disposable copy of the expanded demo also reproduced the exact S1 drag clash, a valid repair and preview, and the five-role CS101 rehearsal through student acknowledgement and 60 Held minutes. The local presentation copy still has the future CS101 class and ended class ready.
- A disposable copy of the same seeded dataset verified the missed-class poll through the S1 representative, weekday publication, and the student timetable. The S1 iCalendar feed returned 72 events and the revoked URL returned HTTP 404.
- The current PostgreSQL driver emits a deprecation notice when some existing transactional reads queue concurrent queries. The run used PostgreSQL 17 and the locked dependencies. Hosted behavior remains outside the verification.

If asked to open source, jump to the named section and line. Describe the input, the decision made on that line, the returned output, and the test that checks it.
