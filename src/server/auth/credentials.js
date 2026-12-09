import "server-only";
import { credentialsSchema } from "#slotwise/features/auth/schema.js";
import { getDb } from "#slotwise/server/db.js";
import { loginLimiter } from "./limiter.js";
import { verifyPassword } from "./password.js";
export async function authenticateCredentials(input) {
  const parsed = credentialsSchema.safeParse(input);
  const rawEmail = typeof input?.email === "string" ? input.email.trim().toLowerCase().slice(0, 254) : "";
  if (!loginLimiter.admit(rawEmail) || !parsed.success) return null;
  const user = await getDb().user.findUnique({ where: { email: parsed.data.email } });
  const valid = await verifyPassword(parsed.data.password, user?.passwordHash);
  if (!valid || !user?.active) return null;
  // JWT holds identity only; authorization always reloads trusted storage.
  return { id: user.id };
}
