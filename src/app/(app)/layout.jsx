import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { AppShell } from "#slotwise/components/app-shell.jsx";
export const dynamic = "force-dynamic";
export default async function AppLayout({ children }) {
  const user = await requirePageSession();
  return (
    <AppShell name={user.name} role={user.role} department={user.department.name}>
      {children}
    </AppShell>
  );
}
