import { getDb } from "@/server/db";
import { sessionIdentity } from "@/server/auth/session";
import { runCopilotRoomSearch } from "@/lib/ai/copilot";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const actorId = await sessionIdentity();
  if (!actorId) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = await getDb().user.findUnique({
    where: { id: actorId },
    select: { active: true, departmentId: true },
  });
  if (!user?.active) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let body: unknown = null;
  try {
    const text = await request.text();
    if (text.length > 4096) {
      return Response.json(
        { ok: false, code: "VALIDATION_ERROR", message: "Prompt payload too large." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    body = JSON.parse(text);
  } catch {
    return Response.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Malformed JSON request." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await runCopilotRoomSearch(user.departmentId, body);
  return Response.json(result, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
