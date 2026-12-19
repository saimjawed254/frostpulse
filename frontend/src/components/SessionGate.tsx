"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, DEMO_AUTH, LIVE_ENDPOINTS } from "@/lib/apiClient";
import { DEMO_ROLES, parseDemoRole, roleForDemoUser, type DemoRole } from "@/lib/demoRoles";
import { startDemoParticipant } from "@/lib/simEngine";
import type { UserRole } from "@/types/frostpulse";

export default function SessionGate({ role, children }: { role: UserRole; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [demoRole, setDemoRole] = useState<DemoRole>();
  const [readyPath, setReadyPath] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(false);
    const requestedRole = DEMO_AUTH ? parseDemoRole(new URLSearchParams(window.location.search).get("demo")) : undefined;
    const requested = requestedRole ? DEMO_ROLES[requestedRole] : undefined;
    const loadSession = requested?.route === pathname
      ? api.auth.judgeLogin(requested.persona, requested.tier, requested.scopeId)
      : api.auth.me();
    loadSession.then(async (session) => {
      if (!active) return;
      if (!session) {
        if (DEMO_AUTH && !LIVE_ENDPOINTS.auth && role === "admin") {
          await api.auth.judgeLogin("admin", "HQ", null);
          if (active) {
            setDemoRole("hq");
            setReadyPath(pathname);
          }
          return;
        }
        router.replace("/");
      } else if (session.user.role !== role || session.nextRoute !== pathname) {
        router.replace(session.nextRoute);
      } else {
        setDemoRole(DEMO_AUTH && session.user.isJudgeDemo ? requestedRole ?? roleForDemoUser(session.user) : undefined);
        setReadyPath(pathname);
      }
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [attempt, pathname, role, router]);

  useEffect(() => {
    if (demoRole && readyPath === pathname) return startDemoParticipant(demoRole);
  }, [demoRole, pathname, readyPath]);

  if (readyPath === pathname) return children;
  return (
    <main className="grid min-h-screen place-content-center gap-3 text-sm text-slate-300">
      {error ? (
        <>
          <p role="alert">Unable to check your session.</p>
          <button onClick={() => setAttempt((value) => value + 1)} className="text-cyan-300">Retry</button>
        </>
      ) : <p role="status">Checking your session…</p>}
    </main>
  );
}
