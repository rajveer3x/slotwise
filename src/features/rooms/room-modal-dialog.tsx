"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

export function RoomModalDialog({
  roomNumber,
  fullPageHref,
  children,
}: {
  roomNumber: string;
  fullPageHref: string;
  children: ReactNode;
}) {
  const router = useRouter();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        router.back();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) router.back();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-panel bg-canvas p-6 shadow-2xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <p className="eyebrow">QUICK ROOM DRAWER</p>
            <h1 id="room-modal-title" className="text-xl font-semibold">
              Room {roomNumber}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <a href={fullPageHref} className="button button-secondary">
              Open full page
            </a>
            <Button
              variant="secondary"
              aria-label="Close room modal"
              onClick={() => router.back()}
            >
              <X size={16} aria-hidden="true" />
              Close
            </Button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
