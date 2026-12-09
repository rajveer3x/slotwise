import "server-only";
import credentialsModule from "next-auth/providers/credentials";
import { authenticateCredentials } from "./credentials.js";
import { authConfig } from "./config.js";
import { getDb } from "#slotwise/server/db.js";
// NextAuth v4 exposes its provider through CommonJS.
const CredentialsProvider = credentialsModule.default ?? credentialsModule;

export function authOptions() {
  const config = authConfig();
  return {
    secret: config.secret,
    useSecureCookies: config.secure,
    session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
    pages: { signIn: "/login", error: "/login" },
    providers: [
      CredentialsProvider({
        name: "Local credentials",
        credentials: { email: { type: "email" }, password: { type: "password" } },
        authorize: authenticateCredentials,
      }),
    ],
    callbacks: {
      async jwt({ token, user }) {
        // Never accept role, department or identity from session update input.
        return { sub: user?.id || token.sub };
      },
      async session({ session, token }) {
        const user = token.sub
          ? await getDb().user.findUnique({
              where: { id: token.sub },
              select: { name: true, email: true, active: true },
            })
          : null;
        return { ...session, user: user?.active ? { name: user.name, email: user.email } : undefined };
      },
      async redirect({ url }) {
        try {
          const target = new URL(url, config.origin);
          if (target.origin === config.origin) return target.href;
        } catch {}
        return `${config.origin}/dashboard`;
      },
    },
  };
}
