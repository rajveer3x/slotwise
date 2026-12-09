import "server-only";
import { headers } from "next/headers.js";
import { NextRequest } from "next/server.js";
import { getToken } from "next-auth/jwt";
import { getDb } from "#slotwise/server/db.js";
import { authConfig } from "./config.js";
export class AccessError extends Error {
  code;
  constructor(code) {
    super(code);
    this.code = code;
  }
}
export async function sessionIdentity() {
  const config = authConfig();
  const token = await getToken({
    req: new NextRequest(config.origin, { headers: await headers() }),
    secret: config.secret,
    secureCookie: config.secure,
  });
  return token?.sub || null;
}
export const actorSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  departmentId: true,
  department: { select: { name: true, timezone: true } },
};
export async function requireSession() {
  const id = await sessionIdentity();
  const user = id ? await getDb().user.findUnique({ where: { id }, select: actorSelect }) : null;
  if (!user?.active) throw new AccessError("UNAUTHORIZED");
  return user;
}
