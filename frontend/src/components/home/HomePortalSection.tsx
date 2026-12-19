"use client";

import Link from "next/link";
import { demoHref, type DemoRole } from "@/lib/demoRoles";
import { ScrollBackdropStatement, type BackdropBeat, type BackdropSentence } from "./ScrollBackdropStatement";

interface HomePortalSectionProps {
  demoAuth: boolean;
  liveAuth: boolean;
  loading: boolean;
  mode: "login" | "signup" | "verify";
  setMode: (m: "login" | "signup" | "verify") => void;
  name: string;
  setName: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  accountType: "member" | "admin";
  setAccountType: (v: "member" | "admin") => void;
  adminAccessCode: string;
  setAdminAccessCode: (v: string) => void;
  code: string;
  setCode: (v: string) => void;
  notice: string;
  setNotice: (v: string) => void;
  error: string | null;
  setError: (v: string | null) => void;
  handleSubmit: (e: React.FormEvent) => void;
  resendCode: () => void;
}

interface RoleRow {
  demoRole: DemoRole;
  idx: string;
  title: string;
  scope: string;
  desc: string;
}

const SANDBOX_ROLES: RoleRow[] = [
  {
    idx: "01",
    demoRole: "hq",
    title: "City Operations Center",
    scope: "HQ · All Patna",
    desc: "Full-city thermal grid, ward threads, public advisories & backup dispatch",
  },
  {
    idx: "02",
    demoRole: "ward",
    title: "Ward Coordinator",
    scope: "Ward PT-01 · Kankarbagh",
    desc: "Assign local vans & volunteers within ward bounds or request HQ backup",
  },
  {
    idx: "03",
    demoRole: "camp",
    title: "Night Shelter Desk",
    scope: "Camp #01 · Facility Desk",
    desc: "Live open-bed inventory and physical blanket handoff confirmations",
  },
  {
    idx: "04",
    demoRole: "citizen",
    title: "Citizen Emergency App",
    scope: "Unified Mobile PWA",
    desc: "Slide-to-send SOS, senior check-ins, and nearby shelters",
  },
  {
    idx: "05",
    demoRole: "volunteer",
    title: "Neighbor Responder View",
    scope: "Peer Rescue · 0–500m",
    desc: "Spoken incoming rescue alerts, route map & shelter drop-off flow",
  },
];

const PORTAL_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "hq",
    term: "City Command HQ",
    figure: "HQ TIER",
    label: "Full Citywide Oversight",
    caption: "Monitor ward thermal drop threads, issue advisories, and deploy cross-ward backup.",
  },
  {
    id: "ward",
    term: "Ward & Shelter Desks",
    figure: "WARD DESK",
    label: "Local Van & Bed Dispatch",
    caption: "Assign local responders inside ward bounds and confirm shelter blanket handoffs.",
  },
  {
    id: "peer",
    term: "Peer SOS & Responder Calls",
    figure: "PEER SOS",
    label: "Multi-Tab Live Sync",
    caption: "Follow a simulated SOS or cold-wave check-in across the connected roles.",
  },
];

const PORTAL_SENTENCE: BackdropSentence = {
  prefix: "Try",
  between01: ", manage",
  between12: ", or test",
  suffix: "in one synchronized simulation.",
};

export function HomePortalSection({
  demoAuth,
  liveAuth,
  loading,
  mode,
  setMode,
  name,
  setName,
  email,
  setEmail,
  phone,
  setPhone,
  password,
  setPassword,
  accountType,
  setAccountType,
  adminAccessCode,
  setAdminAccessCode,
  code,
  setCode,
  notice,
  setNotice,
  error,
  setError,
  handleSubmit,
  resendCode,
}: HomePortalSectionProps) {
  return (
    <section id="portal" className="relative bg-white pb-28 sm:pb-32">
      <ScrollBackdropStatement
        sectionLabel="05 · Enter FrostPulse"
        beats={PORTAL_BEATS}
        sentence={PORTAL_SENTENCE}
      />

      <div className="mx-auto max-w-7xl px-6 sm:px-10">
        <div className="grid items-start gap-12 lg:grid-cols-12">
          {/* Left 7 cols: Open Hairline Role Directory (Zero boxed gradient/pastel cards) */}
          <div data-scrub-reveal className="lg:col-span-7">
            {demoAuth ? (
              <div>
                <div className="flex items-center justify-between border-b border-slate-300 pb-3 font-mono text-[10px] tracking-[0.14em] text-slate-500 uppercase">
                  <span>Interactive Sandbox · Patna Example City</span>
                  <span>No password needed</span>
                </div>

                <Link
                  href="/sandbox"
                  className="mt-4 mb-1 flex items-center justify-between bg-[#061224] px-4 py-3 font-mono text-[11px] font-medium tracking-[0.14em] text-white uppercase transition hover:bg-[#0e2952]"
                >
                  <span>Launch All Synced Views (2×2 Arena)</span>
                  <span aria-hidden="true">→</span>
                </Link>
                <div className="divide-y divide-slate-200 border-b border-slate-200">
                  {SANDBOX_ROLES.map((row) => (
                    <Link
                      key={row.idx}
                      href={demoHref(row.demoRole)}
                      data-row-glide
                      className="group flex w-full items-center justify-between gap-6 py-5 text-left transition hover:bg-slate-50/70 disabled:opacity-50"
                    >
                      <div className="flex min-w-0 items-baseline gap-5">
                        <span className="font-mono text-[11px] text-slate-400 transition group-hover:text-sky-700">
                          {row.idx}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-3">
                            <p className="font-display text-lg font-medium tracking-tight text-[#061224] sm:text-xl">
                              {row.title}
                            </p>
                            <span className="font-mono text-[11px] text-sky-700">{row.scope}</span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{row.desc}</p>
                        </div>
                      </div>

                      <span className="shrink-0 font-mono text-xs tracking-wider text-slate-400 uppercase transition group-hover:translate-x-1 group-hover:text-[#061224]">
                        Launch →
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <div className="border-t border-slate-200 pt-6">
                <p className="font-mono text-xs tracking-wider text-sky-700 uppercase">
                  Verified Member & Coordinator Portal
                </p>
                <p className="mt-2 text-sm text-slate-600">
                  Sign in or register using your verified account details to open your neighborhood app or
                  coordinator dashboard.
                </p>
              </div>
            )}
          </div>

          {/* Right 5 cols: Editorial Hairline Auth Column (Zero floating drop-shadow box) */}
          <div data-scrub-reveal className="border-t border-slate-200 pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-12">
            {liveAuth ? (
              <section>
                <div className="mb-6 flex gap-6 border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("login");
                      setNotice("");
                      setError(null);
                    }}
                    className={`border-b-2 pb-2.5 font-mono text-xs tracking-wider uppercase transition ${
                      mode === "login"
                        ? "border-[#061224] font-semibold text-[#061224]"
                        : "border-transparent text-slate-400 hover:text-[#061224]"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      setNotice("");
                      setError(null);
                    }}
                    className={`border-b-2 pb-2.5 font-mono text-xs tracking-wider uppercase transition ${
                      mode === "signup"
                        ? "border-[#061224] font-semibold text-[#061224]"
                        : "border-transparent text-slate-400 hover:text-[#061224]"
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                  {mode === "signup" && (
                    <input
                      required
                      placeholder="Full Name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] placeholder:text-slate-400 outline-none focus:border-[#061224]"
                    />
                  )}
                  <input
                    required
                    type="email"
                    placeholder="Email address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] placeholder:text-slate-400 outline-none focus:border-[#061224]"
                  />
                  {mode === "signup" && (
                    <input
                      type="tel"
                      placeholder="Phone (optional, e.g. +9198...)"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] placeholder:text-slate-400 outline-none focus:border-[#061224]"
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
                      className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] placeholder:text-slate-400 outline-none focus:border-[#061224]"
                    />
                  ) : (
                    <input
                      required
                      type="password"
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      minLength={mode === "signup" ? 8 : undefined}
                      maxLength={128}
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] placeholder:text-slate-400 outline-none focus:border-[#061224]"
                    />
                  )}

                  {mode === "signup" && (
                    <>
                      <select
                        value={accountType}
                        onChange={(e) => setAccountType(e.target.value as "member" | "admin")}
                        className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] outline-none focus:border-[#061224]"
                      >
                        <option value="member">Citizen / Community Responder</option>
                        <option value="admin">NGO / Shelter Coordinator (Invite Code)</option>
                      </select>
                      {accountType === "admin" && (
                        <input
                          required
                          type="password"
                          placeholder="Organization Invite Code"
                          value={adminAccessCode}
                          onChange={(e) => setAdminAccessCode(e.target.value)}
                          className="border-b border-slate-300 bg-transparent py-2.5 text-sm text-[#061224] placeholder:text-slate-400 outline-none focus:border-[#061224]"
                        />
                      )}
                    </>
                  )}

                  {notice && (
                    <p role="status" className="text-xs font-medium text-sky-700">
                      {notice}
                    </p>
                  )}
                  {mode === "verify" && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={resendCode}
                      className="text-left font-mono text-[11px] font-medium text-sky-600 hover:text-sky-700"
                    >
                      Resend verification code
                    </button>
                  )}
                  {error && (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {error}
                    </p>
                  )}

                  <button
                    disabled={loading}
                    type="submit"
                    className="mt-2 bg-[#061224] py-3.5 font-mono text-xs font-medium tracking-[0.14em] text-white uppercase transition hover:bg-[#0e2952] disabled:opacity-50"
                  >
                    {loading
                      ? "Please wait..."
                      : { login: "Sign In", signup: "Create Account", verify: "Verify Email" }[mode]}
                  </button>
                </form>
              </section>
            ) : (
              <div className="space-y-3 py-2">
                <p className="font-mono text-[11px] tracking-[0.14em] text-slate-400 uppercase">
                  Account Authentication
                </p>
                <p className="text-sm leading-relaxed text-slate-600">
                  Service sign-in is disabled in offline preview mode. Launch any instant workspace from the directory
                  on the left to explore the platform immediately.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
