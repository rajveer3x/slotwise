import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { parseRoomSearchPrompt } from "@/lib/ai/copilot";
import { GET as getEdgeClock } from "@/app/api/clock/route";

describe("Phase 6 Deterministic Copilot Parser & Edge Clock", () => {
  it("parses natural-language room queries into structured filters", () => {
    const parsed = parseRoomSearchPrompt(
      "Find an empty computer lab in block 34 floor 3 capacity 60 with projector and AC at 2pm"
    );
    expect(parsed).toEqual({
      buildingCode: "34",
      floor: 3,
      minCapacity: 60,
      roomKind: "COMPUTER_LAB",
      slotNumberHint: 6,
      requireProjector: true,
      requireSmartBoard: false,
      requireAC: true,
      requireAccessible: false,
    });

    const hall = parseRoomSearchPrompt("accessible lecture hall with smartboard 120 seats slot 2");
    expect(hall.roomKind).toBe("LECTURE_HALL");
    expect(hall.minCapacity).toBe(120);
    expect(hall.slotNumberHint).toBe(2);
    expect(hall.requireSmartBoard).toBe(true);
    expect(hall.requireAccessible).toBe(true);
  });

  it("Edge clock returns valid Asia/Kolkata date, time, and metadata", async () => {
    const res = await getEdgeClock();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.runtime).toBe("edge");
    expect(json.timezone).toBe("Asia/Kolkata");
    expect(json.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(json.time).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });
});
