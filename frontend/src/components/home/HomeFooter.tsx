"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

const SECTION_LINKS = [
  { label: "Blind Spot", href: "#blind-spot" },
  { label: "Protection Loops", href: "#three-loops" },
  { label: "Rescue Flow", href: "#journey" },
  { label: "City Sandbox", href: "#city-sandbox" },
  { label: "Role Access", href: "#portal" },
];

const PLATFORM_LINKS = [
  { label: "Member PWA", href: "/app" },
  { label: "Command Map", href: "/admin" },
  { label: "Shader Study", href: "/threads" },
  { label: "Live Overview", href: "/" },
];

const ROLE_LINKS = [
  { label: "City Command HQ", href: "#portal" },
  { label: "Ward Coordinator", href: "#portal" },
  { label: "Night Shelter Desk", href: "#portal" },
  { label: "Citizen Emergency", href: "#portal" },
  { label: "Neighbor Responder", href: "#portal" },
];

export function HomeFooter() {
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);

  const handleDispatchSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubscribed(true);
    setEmail("");
  };

  return (
    <footer
      id="site-footer"
      className="relative isolate overflow-hidden bg-[#030812] text-[#dce8f7]"
    >
      {/* Main Directory & Cold-Wave Brief Content */}
      <div className="relative z-10 mx-auto max-w-7xl px-6 py-16 sm:px-10 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-8">
          {/* Left Identity & Deployment Column */}
          <div className="space-y-6 lg:col-span-4">
            <div className="flex items-center gap-3">
              <svg
                className="h-6 w-6 fill-none stroke-sky-300 stroke-[2]"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                {[3, 7, 11, 15, 19].map((x, i) => (
                  <path
                    key={x}
                    strokeLinecap="round"
                    d={`M${x} ${3 + (i % 2) * 2}v${16 - (i % 2) * 4}`}
                  />
                ))}
              </svg>
              <span className="fp-heading-font text-2xl font-semibold tracking-[-0.02em] text-white">
                FrostPulse
              </span>
            </div>

            <p className="max-w-[30ch] text-[14px] leading-[1.65] font-normal text-[#c8daf0]/90">
              Building hyperlocal winter resilience that detects cold plunges early, mobilizes nearby neighbors, and routes shelters live.
            </p>

            <ul className="space-y-2.5 text-[13px] text-[#dceafa]/90">
              <li className="flex items-center gap-3">
                <svg className="h-4 w-4 shrink-0 fill-none stroke-sky-300 stroke-[1.7]" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
                <span>dispatch@frostpulse.org</span>
              </li>
              <li className="flex items-center gap-3">
                <svg className="h-4 w-4 shrink-0 fill-none stroke-sky-300 stroke-[1.7]" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.86 19.86 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.86 19.86 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span>0–500m Spoken Triage · 2 km Escalation</span>
              </li>
              <li className="flex items-center gap-3">
                <svg className="h-4 w-4 shrink-0 fill-none stroke-sky-300 stroke-[1.7]" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10z" />
                  <circle cx="12" cy="11" r="2" />
                </svg>
                <span>Multi-City Architecture · NCT Delhi Demo</span>
              </li>
            </ul>

            {/* Quick Route Icon Badges */}
            <div className="flex items-center gap-2.5 pt-1">
              <Link
                href="/admin"
                title="Command Map"
                aria-label="Open Command Map"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/90 text-[#030812] transition hover:bg-white"
              >
                <svg className="h-3.5 w-3.5 fill-none stroke-current stroke-[2]" viewBox="0 0 24 24">
                  <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                </svg>
              </Link>
              <Link
                href="/app"
                title="Member PWA"
                aria-label="Open Member PWA"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/90 text-[#030812] transition hover:bg-white"
              >
                <svg className="h-3.5 w-3.5 fill-none stroke-current stroke-[2]" viewBox="0 0 24 24">
                  <rect x="6" y="2" width="12" height="20" rx="2" />
                  <path d="M12 18h.01" />
                </svg>
              </Link>
              <Link
                href="/threads"
                title="Shader Study"
                aria-label="Open Shader Study"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/90 text-[#030812] transition hover:bg-white"
              >
                <svg className="h-3.5 w-3.5 fill-none stroke-current stroke-[2]" viewBox="0 0 24 24">
                  <path d="M4 17c4-8 12-8 16 0" />
                  <path d="M4 11c4-6 12-6 16 0" />
                </svg>
              </Link>
              <a
                href="#portal"
                title="Role Access"
                aria-label="Jump to Role Access"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/90 text-[#030812] transition hover:bg-white"
              >
                <svg className="h-3.5 w-3.5 fill-none stroke-current stroke-[2]" viewBox="0 0 24 24">
                  <path d="M5 12h14" />
                  <path d="m13 6 6 6-6 6" />
                </svg>
              </a>
            </div>
          </div>

          {/* Right Directory & Dispatch Form Columns */}
          <div className="lg:col-span-8">
            <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
              <div className="lg:col-span-3">
                <p className="fp-heading-font text-[12px] font-semibold tracking-[0.14em] text-white uppercase">
                  Sections
                </p>
                <span className="mt-2.5 mb-4 block h-px w-5 bg-white/35" />
                <ul className="space-y-2.5 text-[13.5px] text-[#dceafa]/90">
                  {SECTION_LINKS.map((item) => (
                    <li key={item.href}>
                      <a href={item.href} className="transition hover:text-white">
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-2">
                <p className="fp-heading-font text-[12px] font-semibold tracking-[0.14em] text-white uppercase">
                  Platform
                </p>
                <span className="mt-2.5 mb-4 block h-px w-5 bg-white/35" />
                <ul className="space-y-2.5 text-[13.5px] text-[#dceafa]/90">
                  {PLATFORM_LINKS.map((item) => (
                    <li key={item.label}>
                      <Link href={item.href} className="transition hover:text-white">
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-3">
                <p className="fp-heading-font text-[12px] font-semibold tracking-[0.14em] text-white uppercase">
                  Active Roles
                </p>
                <span className="mt-2.5 mb-4 block h-px w-5 bg-white/35" />
                <ul className="space-y-2.5 text-[13.5px] text-[#dceafa]/90">
                  {ROLE_LINKS.map((item) => (
                    <li key={item.label}>
                      <a href={item.href} className="transition hover:text-white">
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Advisory Dispatch Subscribe Box */}
              <div className="lg:col-span-4">
                <p className="fp-heading-font text-[12px] font-semibold tracking-[0.14em] text-white uppercase">
                  Cold-Wave Brief
                </p>
                <span className="mt-2.5 mb-4 block h-px w-5 bg-white/35" />
                <p className="mb-4 text-[13.5px] leading-[1.6] text-[#c8daf0]/85">
                  Subscribe to receive ward cold-snap deployment updates & open civic releases.
                </p>

                <form
                  onSubmit={handleDispatchSubmit}
                  className="flex h-10 w-full items-stretch border border-white/35 bg-white/[0.03] transition focus-within:border-sky-300"
                >
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (subscribed) setSubscribed(false);
                    }}
                    placeholder="Enter your email"
                    aria-label="Email for FrostPulse cold-wave updates"
                    className="min-w-0 flex-1 bg-transparent px-3.5 text-[13px] text-white placeholder:text-[#a8c2e0]/65 focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Subscribe"
                    className="flex w-10 shrink-0 items-center justify-center bg-white text-[#030812] transition hover:bg-sky-100"
                  >
                    <svg className="h-4 w-4 fill-none stroke-current stroke-[2]" viewBox="0 0 24 24">
                      <path d="M5 12h14" />
                      <path d="m13 6 6 6-6 6" />
                    </svg>
                  </button>
                </form>

                {subscribed ? (
                  <p className="mt-2 text-[12px] text-sky-300">
                    Dispatch request noted for winter city updates.
                  </p>
                ) : null}
              </div>
            </div>

            {/* Subtle Right-Aligned Policy & Network Notes Row */}
            <div className="mt-10 flex flex-wrap items-center justify-start gap-x-4 gap-y-2 border-t border-white/10 pt-6 text-[12px] text-[#c8daf0]/70 lg:justify-end">
              <span>Proactive Weather Shield</span>
              <span className="text-white/25">|</span>
              <span>Non-Diagnostic Triage Summaries</span>
              <span className="text-white/25">|</span>
              <span>FrostPulse Civic Network</span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
