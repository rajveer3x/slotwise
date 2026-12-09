import Link from "next/link";
import { PollCard } from "#slotwise/features/makeup-polls/components.jsx";
import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { AccessError } from "#slotwise/server/auth/session.js";
import { readMakeupPolls } from "#slotwise/server/services/makeup-polls.js";
export default async function MakeupPollsPage({ searchParams }) {
  const actor = await requirePageSession();
  const { poll } = await searchParams;
  const selected = Array.isArray(poll) ? poll[0] : poll;
  let workspace;
  try {
    workspace = await readMakeupPolls(actor.id, selected);
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1>Poll unavailable</h1>
        <p className="mt-3">Your account cannot access this poll.</p>
      </main>
    );
  }
  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="mb-2 text-sm text-text-secondary">{actor.department.name} · Asia/Kolkata</p>
      <h1>Make-up polls</h1>
      <p className="page-description">
        Section representatives can share a preference. The coordinator publishes the makeup after reviewing
        current availability.
      </p>
      <div className="my-4 flex flex-wrap gap-4">
        {selected && (
          <Link className="inline-link" href="/makeup-polls">
            All make-up polls
          </Link>
        )}
        {workspace.manager && (
          <>
            <Link className="inline-link" href="/makeup">
              Open Make-up classes
            </Link>
            <Link className="inline-link" href="/resolutions">
              Open Class recovery
            </Link>
          </>
        )}
      </div>
      <div className="mt-6 grid gap-5">
        {workspace.polls.map((row) => (
          <PollCard key={row.id} poll={row} manager={workspace.manager} />
        ))}
        {!workspace.polls.length && (
          <p className="schedule-panel">
            {workspace.manager
              ? "No makeup polls yet. Open one from a weekday candidate in Class recovery."
              : workspace.representative
                ? "No makeup polls for your section yet."
                : "Polls are available to designated section representatives."}
          </p>
        )}
      </div>
    </main>
  );
}
