import { NextRequest } from "next/server";
import { AccessError, sessionIdentity } from "@/server/auth/session";
import { studentSearchQuerySchema } from "@/features/analytics/schema";
import { searchStudents } from "@/server/services/analytics";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const actorId = await sessionIdentity();
  if (!actorId) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = studentSearchQuerySchema.safeParse({
    q: request.nextUrl.searchParams.get("q") ?? "",
  });
  if (!parsed.success) {
    return Response.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Invalid search query." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const data = await searchStudents(actorId, parsed.data.q);
    return Response.json(
      { ok: true, ...data },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof AccessError) {
      return Response.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.code === "UNAUTHORIZED" ? 401 : 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    throw err;
  }
}
