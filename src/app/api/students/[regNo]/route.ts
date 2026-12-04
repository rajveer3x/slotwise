import { AccessError, sessionIdentity } from "@/server/auth/session";
import { getStudentProfileByRegNo } from "@/server/services/analytics";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ regNo: string }> }
) {
  const actorId = await sessionIdentity();
  if (!actorId) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { regNo } = await context.params;
  try {
    const profile = await getStudentProfileByRegNo(actorId, regNo);
    if (!profile) {
      return Response.json(
        { ok: false, code: "NOT_FOUND", message: `Student ${regNo} was not found.` },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }
    return Response.json(
      { ok: true, ...profile },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof AccessError) {
      return Response.json(
        {
          ok: false,
          code: err.code,
          message:
            err.code === "FORBIDDEN"
              ? "Students can only view their own academic profile."
              : "Authentication required.",
        },
        { status: err.code === "UNAUTHORIZED" ? 401 : 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    throw err;
  }
}
