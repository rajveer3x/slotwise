"use client";
import { useRef, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { credentialsSchema, loginFailure } from "../schema";

const DEMO_ACCOUNTS = [
  { label: "Campus Admin", role: "ADMIN · CSE", email: "admin@campus.edu" },
  { label: "CSE Faculty", role: "FACULTY · CSE", email: "rajesh.sharma.01@campus.edu" },
  { label: "CSE Student", role: "STUDENT · K24CB", email: "12404352@student.campus.edu" },
  { label: "Legacy Demo Admin", role: "ADMIN · Computing", email: "admin@demo.slotwise.test" },
] as const;

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const passwordRef = useRef<HTMLInputElement>(null);

  function selectDemoAccount(demoEmail: string) {
    setEmail(demoEmail);
    setSelectedPreset(demoEmail);
    setMessage("");
    passwordRef.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const parsed = credentialsSchema.safeParse(Object.fromEntries(data));
    if (!parsed.success) {
      setMessage("Enter a valid email and a password of at most 128 bytes.");
      return;
    }
    setPending(true);
    setMessage("");
    try {
      const result = await signIn("credentials", {
        ...parsed.data,
        redirect: false,
        callbackUrl: "/dashboard",
      });
      if (result?.ok && !result.error) {
        window.location.assign(new URL("/dashboard", window.location.origin).href);
        return;
      }
      setMessage(loginFailure);
    } catch {
      setMessage("Sign-in is unavailable. Please try again.");
    }
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="mt-6 grid gap-4" aria-busy={pending}>
      <div className="rounded-control border border-border-subtle bg-surface-subtle p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
          Quick Demo Role Switcher
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEMO_ACCOUNTS.map((acct) => {
            const active = selectedPreset === acct.email;
            return (
              <button
                key={acct.email}
                type="button"
                onClick={() => selectDemoAccount(acct.email)}
                aria-pressed={active}
                className={`min-h-11 rounded-control border px-3 py-2 text-left text-xs transition-colors ${
                  active
                    ? "border-info bg-primary-tint text-info"
                    : "border-border-subtle bg-canvas text-text-primary hover:bg-surface-hover"
                }`}
              >
                <span className="block font-semibold">{acct.label}</span>
                <span className="block text-[11px] text-text-secondary">{acct.role}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-text-secondary">
          Select a role to prefill its seeded email, then enter your local <code>DEMO_SEED_PASSWORD</code> from <code>.env</code>.
        </p>
      </div>

      <div>
        <label htmlFor="email" className="mb-2 block font-medium">
          Email
        </label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setSelectedPreset(null);
          }}
          aria-describedby="login-help login-result"
        />
      </div>

      <div>
        <label htmlFor="password" className="mb-2 block font-medium">
          Password
        </label>
        <Input
          ref={passwordRef}
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={128}
          aria-describedby="login-result"
        />
      </div>

      <p id="login-help" className="text-sm text-text-secondary">
        Use your seeded demo account. Ask your local project administrator if you need access.
      </p>
      <p id="login-result" role="status" className="text-sm text-danger">
        {message}
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
