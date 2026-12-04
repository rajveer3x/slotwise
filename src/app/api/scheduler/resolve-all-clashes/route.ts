import { authConfig } from "@/server/auth/config";
import { sessionIdentity } from "@/server/auth/session";
import { resolveAllClashesForDate } from "@/lib/scheduler/clashResolver";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== authConfig().origin) {
    return Response.json(
      { ok: false, code: "FORBIDDEN", message: "Cross-origin clash resolution requests are forbidden." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const actorId = await sessionIdentity();
  if (!actorId) {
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
        { ok: false, code: "VALIDATION_ERROR", message: "Request body too large." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    body = JSON.parse(text);
  } catch {
    return Response.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Malformed JSON request body." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await resolveAllClashesForDate(actorId, body);
  return Response.json(result, {
    status: result.ok ? 200 : result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
