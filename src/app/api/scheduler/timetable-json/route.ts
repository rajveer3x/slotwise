import { authConfig } from "@/server/auth/config";
import { sessionIdentity } from "@/server/auth/session";
import {
  exportActiveTimetableAsJson,
  previewCampusTimetableJson,
  publishCampusTimetableJson,
} from "@/server/services/timetable-publisher";

export const runtime = "nodejs";

const MAX_TIMETABLE_JSON_BYTES = 10 * 1024 * 1024; // 10 MB supports full campus_seed_data.json

export async function GET(request: Request) {
  const actorId = await sessionIdentity();
  if (!actorId) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await exportActiveTimetableAsJson(actorId);
  if (!result.ok) {
    return Response.json(result, {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const url = new URL(request.url);
  const asDownload = url.searchParams.get("download") === "1";

  return Response.json(result.payload, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
      ...(asDownload
        ? {
            "Content-Disposition":
              'attachment; filename="campusflow-active-timetable.json"',
          }
        : {}),
    },
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== authConfig().origin) {
    return Response.json(
      {
        ok: false,
        code: "FORBIDDEN",
        message: "Cross-origin timetable upload requests are forbidden.",
      },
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

  let parsedBody: unknown = null;
  try {
    const text = await request.text();
    if (text.length > MAX_TIMETABLE_JSON_BYTES) {
      return Response.json(
        {
          ok: false,
          code: "VALIDATION_ERROR",
          message: "Uploaded JSON exceeds the 10 MB limit.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    parsedBody = JSON.parse(text);
  } catch {
    return Response.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Malformed JSON payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const envelope =
    parsedBody && typeof parsedBody === "object"
      ? (parsedBody as Record<string, unknown>)
      : {};
  const action = envelope.action === "preview" ? "preview" : "publish";
  const payload =
    "payload" in envelope && envelope.payload !== undefined
      ? envelope.payload
      : parsedBody;

  const result =
    action === "preview"
      ? await previewCampusTimetableJson(actorId, payload)
      : await publishCampusTimetableJson(actorId, payload);

  return Response.json(result, {
    status: result.ok ? 200 : result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
