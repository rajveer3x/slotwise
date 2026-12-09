import { AuditWorkspace } from "#slotwise/features/audit/components.jsx";
import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { AccessError } from "#slotwise/server/auth/session.js";
import { auditActions, readAudit } from "#slotwise/server/services/audit.js";
export default async function AuditPage({ searchParams }) {
  const actor = await requirePageSession();
  let result;
  try {
    result = await readAudit(actor.id, await searchParams);
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1>Access denied</h1>
        <p>You can only view audit events within your authorized department.</p>
      </main>
    );
  }
  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">{actor.department.name} · Asia/Kolkata</p>
      <h1>Audit history</h1>
      <p className="page-description">
        Review recorded departmental changes and the staff accounts that made them.
      </p>
      <AuditWorkspace result={result} actions={auditActions} />
    </main>
  );
}
