import { Suspense, type ReactNode } from "react";

export default function DashboardParallelLayout({
  children,
  liveRooms,
  leaveQueue,
}: {
  children: ReactNode;
  liveRooms: ReactNode;
  leaveQueue: ReactNode;
}) {
  return (
    <>
      {children}
      <aside
        aria-label="Live CampusFlow Signals"
        className="mx-auto grid w-full max-w-[1440px] gap-6 px-5 pb-8 md:grid-cols-2 md:px-8"
      >
        <Suspense fallback={null}>{liveRooms}</Suspense>
        <Suspense fallback={null}>{leaveQueue}</Suspense>
      </aside>
    </>
  );
}
