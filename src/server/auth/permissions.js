import "server-only";
import { AccessError } from "./session.js";
export function requireScope(actor, roles, departmentId) {
  if (!actor?.active) throw new AccessError("UNAUTHORIZED");
  if (!roles.includes(actor.role) || actor.departmentId !== departmentId) throw new AccessError("FORBIDDEN");
}
