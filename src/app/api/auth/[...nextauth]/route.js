import nextAuthModule from "next-auth";
import { authOptions } from "#slotwise/server/auth/options.js";
export const runtime = "nodejs";
const NextAuth = nextAuthModule.default ?? nextAuthModule;
async function handler(request, context) {
  return NextAuth(authOptions())(request, context);
}
export { handler as GET, handler as POST };
