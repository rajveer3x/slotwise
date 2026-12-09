import { candidateId } from "#slotwise/domain/resolution/engine.js";
/** The engine's canonical identity includes tier, obligation, course, faculty, room and exact interval. */
export function exactCandidate(candidate, canonicalId) {
  return candidate.id === canonicalId && candidate.id === candidateId(candidate.tier, candidate.assignments);
}
export function invitationExpiry(now, start, hours = 24) {
  return new Date(Math.min(now.getTime() + hours * 3600000, start.getTime()));
}
export function coverState(status, expiresAt, now) {
  return status === "PENDING" && now >= expiresAt ? "EXPIRED" : status;
}
