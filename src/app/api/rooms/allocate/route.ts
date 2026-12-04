import { authConfig } from "@/server/auth/config";
import { sessionIdentity } from "@/server/auth/session";
import { allocateOrRescheduleRoom } from "@/server/services/rooms";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== authConfig().origin) {
    return Response.json(
      { ok: false, code: "FORBIDDEN", message: "Cross-origin room allocation requests are forbidden." },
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

  const reader = request.body?.getReader();
  let input: unknown = null;
  if (reader) {
    const decoder = new TextDecoder();
    let json = "";
    let bytes = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 16384) {
          await reader.cancel();
          return Response.json(
            { ok: false, code: "VALIDATION_ERROR", message: "Request payload too large." },
            { status: 400, headers: { "Cache-Control": "no-store" } }
          );
        }
        json += decoder.decode(value, { stream: true });
      }
      input = JSON.parse(json + decoder.decode());
    } catch {
      return Response.json(
        { ok: false, code: "VALIDATION_ERROR", message: "Malformed JSON request body." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    } finally {
      reader.releaseLock();
    }
  }

  const result = await allocateOrRescheduleRoom(actorId, input);
  return Response.json(result, {
    status: result.ok ? 200 : result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
