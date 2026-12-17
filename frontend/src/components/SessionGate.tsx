"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, DEMO_AUTH, LIVE_ENDPOINTS } from "@/lib/apiClient";
import type { UserRole } from "@/types/frostpulse";

export default function SessionGate({ role, children }: { role: UserRole; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [readyPath, setReadyPath] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(false);
    api.auth.me().then(async (session) => {
      if (!active) return;
      if (!session) {
        if (DEMO_AUTH && !LIVE_ENDPOINTS.auth && role === "admin") {
          await api.auth.judgeLogin("admin", "HQ", null);
          if (active) setReadyPath(pathname);
          return;
        }
        router.replace("/");
      } else if (session.user.role !== role || session.nextRoute !== pathname) {
        router.replace(session.nextRoute);
      } else setReadyPath(pathname);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [attempt, pathname, role, router]);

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
