"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { RoomKind } from "@/generated/prisma/enums";
import type { RoomAvailabilitySnapshot } from "@/server/services/rooms";

export interface RoomFinderFilters {
  date: string;
  timeSlotId: string;
  buildingId: string;
  floor: number | null;
  roomKind: RoomKind | "";
  onlyFree: boolean;
}

interface FinderContextValue {
  filters: RoomFinderFilters;
  snapshot: RoomAvailabilitySnapshot;
  loading: boolean;
  error: string | null;
  lastRefreshedLabel: string;
  setDate: (date: string) => void;
  setTimeSlotId: (timeSlotId: string) => void;
  selectBuilding: (buildingId: string) => void;
  setFloor: (floor: number | null) => void;
  setRoomKind: (roomKind: RoomKind | "") => void;
  setOnlyFree: (onlyFree: boolean) => void;
  applyBatchFilters: (patch: Partial<RoomFinderFilters>) => void;
  refreshNow: () => void;
}

const FinderContext = createContext<FinderContextValue | null>(null);

function formatIstClock(isoTimestamp: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(isoTimestamp));
  } catch {
    return "Just now";
  }
}

export function FinderProvider({
  initialSnapshot,
  initialFilters,
  children,
}: {
  initialSnapshot: RoomAvailabilitySnapshot;
  initialFilters: RoomFinderFilters;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [filters, setFilters] = useState<RoomFinderFilters>(initialFilters);
  const [snapshot, setSnapshot] = useState<RoomAvailabilitySnapshot>(initialSnapshot);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRenderRef = useRef(true);

  const syncUrl = useCallback(
    (next: RoomFinderFilters) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("date", next.date);
      if (next.timeSlotId) params.set("slot", next.timeSlotId);
      else params.delete("slot");
      if (next.buildingId) params.set("building", next.buildingId);
      else params.delete("building");
      if (next.floor !== null) params.set("floor", String(next.floor));
      else params.delete("floor");
      if (next.roomKind) params.set("type", next.roomKind);
      else params.delete("type");
      if (next.onlyFree) params.set("free", "true");
      else params.delete("free");
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const fetchSnapshot = useCallback(
    async (target: RoomFinderFilters, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ date: target.date });
        if (target.timeSlotId) qs.set("timeSlotId", target.timeSlotId);
        if (target.buildingId) qs.set("buildingId", target.buildingId);
        if (target.floor !== null) qs.set("floor", String(target.floor));
        if (target.roomKind) qs.set("roomKind", target.roomKind);
        if (target.onlyFree) qs.set("onlyFree", "true");

        const res = await fetch(`/api/rooms?${qs.toString()}`, {
          cache: "no-store",
          signal,
        });
        const body = (await res.json()) as
          | ({ ok: true } & RoomAvailabilitySnapshot)
          | { ok: false; message?: string };

        if (!res.ok || !body.ok) {
          setError(
            "message" in body && body.message
              ? body.message
              : "Could not refresh live room occupancy."
          );
          return;
        }
        setSnapshot(body);
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") return;
        setError("Network error while polling live room occupancy.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Fetch when filters change (skip duplicate fetch on initial mount when SSR snapshot matches)
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    const controller = new AbortController();
    void fetchSnapshot(filters, controller.signal);
    return () => controller.abort();
  }, [filters, fetchSnapshot]);

  // 30-second live polling loop cleanly using pure React useEffect + setInterval
  useEffect(() => {
    const controller = new AbortController();
    const timer = setInterval(() => {
      void fetchSnapshot(filters, controller.signal);
    }, 30_000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [filters, fetchSnapshot]);

  const updateFilters = useCallback(
    (updater: (prev: RoomFinderFilters) => RoomFinderFilters) => {
      setFilters((prev) => {
        const next = updater(prev);
        syncUrl(next);
        return next;
      });
    },
    [syncUrl]
  );

  const setDate = useCallback(
    (date: string) => updateFilters((p) => ({ ...p, date })),
    [updateFilters]
  );
  const setTimeSlotId = useCallback(
    (timeSlotId: string) => updateFilters((p) => ({ ...p, timeSlotId })),
    [updateFilters]
  );
  const selectBuilding = useCallback(
    (buildingId: string) =>
      updateFilters((p) => ({
        ...p,
        buildingId: p.buildingId === buildingId ? "" : buildingId,
        floor: null,
      })),
    [updateFilters]
  );
  const setFloor = useCallback(
    (floor: number | null) => updateFilters((p) => ({ ...p, floor })),
    [updateFilters]
  );
  const setRoomKind = useCallback(
    (roomKind: RoomKind | "") => updateFilters((p) => ({ ...p, roomKind })),
    [updateFilters]
  );
  const setOnlyFree = useCallback(
    (onlyFree: boolean) => updateFilters((p) => ({ ...p, onlyFree })),
    [updateFilters]
  );
  const applyBatchFilters = useCallback(
    (patch: Partial<RoomFinderFilters>) => updateFilters((p) => ({ ...p, ...patch })),
    [updateFilters]
  );

  const refreshNow = useCallback(() => {
    void fetchSnapshot(filters);
  }, [fetchSnapshot, filters]);

  const value = useMemo<FinderContextValue>(
    () => ({
      filters,
      snapshot,
      loading,
      error,
      lastRefreshedLabel: formatIstClock(snapshot.generatedAt),
      setDate,
      setTimeSlotId,
      selectBuilding,
      setFloor,
      setRoomKind,
      setOnlyFree,
      applyBatchFilters,
      refreshNow,
    }),
    [
      filters,
      snapshot,
      loading,
      error,
      setDate,
      setTimeSlotId,
      selectBuilding,
      setFloor,
      setRoomKind,
      setOnlyFree,
      applyBatchFilters,
      refreshNow,
    ]
  );

  return <FinderContext.Provider value={value}>{children}</FinderContext.Provider>;
}

export function useRoomFinder(): FinderContextValue {
  const ctx = useContext(FinderContext);
  if (!ctx) {
    throw new Error("useRoomFinder must be used inside FinderProvider.");
  }
  return ctx;
}
