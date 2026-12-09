import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { AccessError } from "#slotwise/server/auth/session.js";
import { readDeliveryWorkspace } from "#slotwise/server/services/delivery.js";
import { DeliveryView } from "#slotwise/features/delivery/components.jsx";
export default async function DeliveryPage({ searchParams }) {
  const actor = await requirePageSession(),
    query = await searchParams;
  const semester = Array.isArray(query.semester) ? query.semester[0] : query.semester;
  let workspace;
  try {
    workspace = await readDeliveryWorkspace(actor.id, semester);
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
  }
  if (workspace)
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <p className="eyebrow mb-2">{actor.department.name} · Asia/Kolkata · Synthetic demo</p>
        <h1 className="text-2xl font-semibold">Class delivery</h1>
        <p className="page-description">Record held or not-held classes independently of scheduling.</p>
        <DeliveryView workspace={workspace} />
      </main>
    );
  return (
    <main id="main-content" className="app-content">
      <h1 className="text-2xl font-semibold">Access denied</h1>
      <p>Delivery is available to assigned faculty and departmental staff.</p>
    </main>
  );
}
