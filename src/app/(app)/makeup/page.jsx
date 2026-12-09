import Link from "next/link";
import { buttonClassName } from "#slotwise/components/ui/button.jsx";
import { DeliveryView } from "#slotwise/features/delivery/components.jsx";
import { ResolutionWorkspaceView } from "#slotwise/features/resolutions/components.jsx";
import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { AccessError } from "#slotwise/server/auth/session.js";
import { readDeliveryWorkspace } from "#slotwise/server/services/delivery.js";
import { readRecoveryPolls } from "#slotwise/server/services/makeup-polls.js";
import { readResolutionWorkspace } from "#slotwise/server/services/resolutions.js";

export default async function MakeupPage({ searchParams }) {
  const actor = await requirePageSession();
  const query = await searchParams;
  const canSchedule = ["ADMIN", "COORDINATOR"].includes(actor.role);
  const classId = typeof query.class === "string" ? query.class : undefined;
  const semester = typeof query.semester === "string" ? query.semester : undefined;
  const pollId = typeof query.poll === "string" ? query.poll : undefined;
  let workspace, polls;

  try {
    if (canSchedule) {
      workspace = await readResolutionWorkspace(actor.id, classId, { missedOnly: true });
      polls = await readRecoveryPolls(actor.id, workspace, pollId);
    } else if (["FACULTY", "HOD"].includes(actor.role) && !classId) {
      const delivery = await readDeliveryWorkspace(actor.id, semester);
      workspace = {
        ...delivery,
        classes: delivery.classes.filter((item) => item.canConfirm || item.deliveryStatus === "NOT_HELD"),
      };
    }
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
  }

  if (!workspace) {
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1>Access denied</h1>
        <p className="page-description">
          Make-up planning is available to the department coordinator or administrator.
        </p>
      </main>
    );
  }

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">{actor.department.name} · Asia/Kolkata</p>
      <h1>Make-up classes</h1>
      {canSchedule ? (
        <>
          <p className="page-description">
            Choose a missed class to review available days, times, and rooms. Save an option, review the
            change, and publish it to the student timetable.
          </p>
          <Link className={`${buttonClassName("secondary")} mt-4`} href="/resolutions">
            Recover classes affected by approved leave
          </Link>
          <ResolutionWorkspaceView workspace={workspace} missedOnly polls={polls} pollId={pollId} />
        </>
      ) : (
        <>
          <p className="page-description">
            Report an ended class as missed so your coordinator can schedule its make-up.
          </p>
          <DeliveryView workspace={workspace} makeup />
        </>
      )}
    </main>
  );
}
