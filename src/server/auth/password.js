import "server-only";
import { randomBytes } from "node:crypto";
import { hash, verify, argon2id } from "argon2";
export function hashPassword(password) {
  return hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
}
let dummyHash;
export async function verifyPassword(password, passwordHash) {
  dummyHash ??= hashPassword(randomBytes(32).toString("hex"));
  const candidate = passwordHash || (await dummyHash);
  try {
    return (await verify(candidate, password)) && !!passwordHash;
  } catch {
    return false;
  }
}
