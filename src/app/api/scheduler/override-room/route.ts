import { authConfig } from "@/server/auth/config";
import { sessionIdentity } from "@/server/auth/session";
import { handleSuddenRoomOverride } from "@/lib/scheduler/clashResolver";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== authConfig().origin) {
    return Response.json(
      { ok: false, code: "FORBIDDEN", message: "Cross-origin scheduler override requests are forbidden." },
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
    if (text.length > 16384) {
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

  const result = await handleSuddenRoomOverride(actorId, body);
  return Response.json(result, {
    status: result.ok ? 200 : result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
