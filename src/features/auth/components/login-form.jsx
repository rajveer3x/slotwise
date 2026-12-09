"use client";
import { useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { Button } from "#slotwise/components/ui/button.jsx";
import { Input } from "#slotwise/components/ui/input.jsx";
import { credentialsSchema, loginFailure } from "../schema.js";
const DEMO_ACCOUNTS = [
  { label: "Administrator", role: "ADMIN", email: "admin@demo.slotwise.test" },
  { label: "Timetable coordinator", role: "COORDINATOR", email: "coordinator@demo.slotwise.test" },
  { label: "Head of department", role: "HOD", email: "hod@demo.slotwise.test" },
  { label: "Requesting faculty", role: "FACULTY", email: "faculty@demo.slotwise.test" },
  { label: "Demo substitute · Faculty 5", role: "FACULTY", email: "faculty5@demo-computing.slotwise.test" },
  { label: "Section S1 student", role: "STUDENT", email: "student@demo.slotwise.test" },
];
export function LoginForm() {
  const [email, setEmail] = useState("");
  const [selectedPreset, setSelectedPreset] = useState(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const passwordRef = useRef(null);
  function selectDemoAccount(demoEmail) {
    setEmail(demoEmail);
    setSelectedPreset(demoEmail);
    setMessage("");
    passwordRef.current?.focus();
  }
  async function submit(event) {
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
          Synthetic demo accounts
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
          Select an account to fill in its email, then enter the password configured when it was seeded.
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
