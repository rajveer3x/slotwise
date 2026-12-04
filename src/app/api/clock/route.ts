export const runtime = "edge";

const CSE_SLOT_WINDOWS = [
  { slotNumber: 1, startMinute: 540, endMinute: 600, label: "09:00-10:00" },
  { slotNumber: 2, startMinute: 600, endMinute: 660, label: "10:00-11:00" },
  { slotNumber: 3, startMinute: 660, endMinute: 720, label: "11:00-12:00" },
  { slotNumber: 4, startMinute: 720, endMinute: 780, label: "12:00-13:00" },
  { slotNumber: 5, startMinute: 780, endMinute: 840, label: "13:00-14:00" },
  { slotNumber: 6, startMinute: 840, endMinute: 900, label: "14:00-15:00" },
  { slotNumber: 7, startMinute: 900, endMinute: 960, label: "15:00-16:00" },
  { slotNumber: 8, startMinute: 960, endMinute: 1020, label: "16:00-17:00" },
];

export async function GET() {
  const now = new Date();
  const istDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  const timeStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(now);

  const [hh, mm] = timeStr.split(":").map(Number);
  const currentMinute = hh * 60 + mm;
  const activeSlot =
    CSE_SLOT_WINDOWS.find(
      (s) => currentMinute >= s.startMinute && currentMinute < s.endMinute
    ) ?? null;

  return Response.json(
    {
      ok: true,
      runtime: "edge",
      timezone: "Asia/Kolkata",
      date: istDate,
      time: timeStr,
      activeSlot,
      utc: now.toISOString(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
