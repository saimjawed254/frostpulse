"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, Snowflake, UserCheck, Users } from "lucide-react";
import { api, ApiError, DEMO_AUTH, LIVE_ENDPOINTS } from "@/lib/apiClient";
import type { AdminTier } from "@/types/frostpulse";

export default function HomePage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup" | "verify">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState<"member" | "admin">("member");
  const [adminAccessCode, setAdminAccessCode] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setNotice("");
    try {
      if (mode === "verify") {
        await api.auth.verify(email, code);
        setCode("");
        setMode("login");
        setNotice("Email verified. Sign in to continue.");
      } else if (mode === "signup") {
        const pending = await api.auth.signup({
          name,
          email,
          phone: phone || undefined,
          password,
          accountType,
          adminAccessCode: accountType === "admin" ? adminAccessCode : null,
        });
        setEmail(pending.email);
        setPassword("");
        setAdminAccessCode("");
        setMode("verify");
        setNotice("Enter the six-digit verification code sent to your email.");
      } else {
        const res = await api.auth.login(email, password);
        router.push(res.nextRoute);
      }
    } catch (err) {
      if (err instanceof ApiError && ["EMAIL_UNVERIFIED", "ACCOUNT_EXISTS"].includes(err.code)) {
        setMode("verify");
        setPassword("");
        setAdminAccessCode("");
      }
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    setError(null);
    setNotice("");
    setLoading(true);
    try {
      await api.auth.resendVerification(email);
      setNotice("If the account is awaiting verification, a new code has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send the verification code.");
    } finally {
      setLoading(false);
    }
  }

  async function enterAsJudge(
    persona: "admin" | "citizen" | "volunteer",
    adminTier: AdminTier = "HQ",
    scopeId: string | null = null
  ) {
    setLoading(true);
    try {
      const res = await api.auth.judgeLogin(persona, adminTier, scopeId);
      router.push(res.nextRoute);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-8 px-4 py-10">
      <div className="flex flex-col gap-2">
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
          <Snowflake className="h-3.5 w-3.5" /> AWS Winter Hacks · Hyperlocal Cold-Wave Shield
        </div>
        <h1 className="text-4xl font-bold tracking-tight text-white">FrostPulse</h1>
        <p className="max-w-2xl text-sm text-slate-400">
          Proactive cold-snap senior protection, sub-minute radius SOS rescue, and hierarchical NGO/municipal dispatch.
        </p>
      </div>

      {/* Judge Quick-Bypass Panel */}
      {DEMO_AUTH && <section className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-amber-300">Judge Quick-Bypass (Ephemeral Demo Sessions)</h2>
            <p className="text-xs text-slate-400">
              Spawns an isolated temporary user profile per click so concurrent testers never collide.
            </p>
          </div>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <button
            disabled={loading}
            onClick={() => enterAsJudge("admin", "HQ", null)}
            className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <ShieldAlert className="h-4 w-4" /> HQ Command
          </button>
          <button
            disabled={loading}
            onClick={() => enterAsJudge("admin", "WARD", "zone_jahangirpuri")}
            className="flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-950/60 px-3 py-2.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-900/60"
          >
            Ward Officer (N-04)
          </button>
          <button
            disabled={loading}
            onClick={() => enterAsJudge("admin", "CAMP", "shl_01")}
            className="flex items-center justify-center gap-2 rounded-xl border border-purple-500/40 bg-purple-950/60 px-3 py-2.5 text-xs font-semibold text-purple-200 hover:bg-purple-900/60"
          >
            Camp Desk (#14)
          </button>
          <button
            disabled={loading}
            onClick={() => enterAsJudge("citizen")}
            className="flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Users className="h-4 w-4" /> Member A (Ramesh)
          </button>
          <button
            disabled={loading}
            onClick={() => enterAsJudge("volunteer")}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <UserCheck className="h-4 w-4" /> Member B (Aarav)
          </button>
        </div>
      </section>}

      {/* Real Cognito Sign In / Sign Up Card */}
      {LIVE_ENDPOINTS.auth && <section className="max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="mb-4 flex gap-2 rounded-lg bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => { setMode("login"); setNotice(""); setError(null); }}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold ${
              mode === "login" ? "bg-slate-800 text-white" : "text-slate-400"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode("signup"); setNotice(""); setError(null); }}
            className={`flex-1 rounded-md py-1.5 text-xs font-semibold ${
              mode === "signup" ? "bg-slate-800 text-white" : "text-slate-400"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {mode === "signup" && (
            <input
              required
              placeholder="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          )}
          <input
            required
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          {mode === "signup" && (
            <input
              type="tel"
              placeholder="Phone (optional, e.g. +9198...)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          )}
          {mode === "verify" ? (
            <input
              required
              aria-label="Email verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="Six-digit verification code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          ) : <input
            required
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={mode === "signup" ? 8 : undefined}
            maxLength={128}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />}

          {mode === "signup" && (
            <>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as "member" | "admin")}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="member">Citizen / Community Volunteer</option>
                <option value="admin">NGO / Camp Admin (Requires Invite Code)</option>
              </select>
              {accountType === "admin" && (
                <input
                  required
                  type="password"
                  placeholder="Admin Invite Code"
                  value={adminAccessCode}
                  onChange={(e) => setAdminAccessCode(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              )}
            </>
          )}

          {notice && <p role="status" className="text-xs text-slate-300">{notice}</p>}
          {mode === "verify" && (
            <button type="button" disabled={loading} onClick={resendCode} className="text-left text-xs text-cyan-300">
              Resend verification code
            </button>
          )}
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}

          <button
            disabled={loading}
            type="submit"
            className="mt-1 rounded-lg bg-cyan-600 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
          >
            {loading ? "Please wait..." : { login: "Sign In", signup: "Sign Up", verify: "Verify Email" }[mode]}
          </button>
        </form>
      </section>}
      {!LIVE_ENDPOINTS.auth && !DEMO_AUTH && (
        <p className="text-sm text-slate-400">Authentication is unavailable until the FrostPulse API is configured.</p>
      )}
    </main>
  );
}
