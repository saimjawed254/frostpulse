"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DEMO_AUTH } from "@/lib/apiClient";
import { DEMO_ROLES, DEMO_ZONE, demoHref, type DemoRole } from "@/lib/demoRoles";
import { makeMockJudgeUser } from "@/lib/mockData";
import {
  broadcastMockEvent, mockCreateSos, mockNotifyTrustedContact, mockResetDb,
  mockTriggerColdSnap, mockTriggerZoneCheckin, readDb, subscribeMockBus, writeDb,
} from "@/lib/mockStore";
import type { Incident } from "@/types/frostpulse";
import { startDemoParticipant } from "@/lib/simEngine";

function SandboxFrame({ role }: { role: DemoRole }) {
  const frameSlot = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const isMobileView = DEMO_ROLES[role].route === "/app";
  const width = isMobileView ? 390 : 1366;
  const height = isMobileView ? 844 : 840;

  useEffect(() => {
    const slot = frameSlot.current;
    if (!slot) return;

    const fit = (availableWidth: number, availableHeight: number) => {
      if (availableWidth <= 0 || availableHeight <= 0) return;
      setScale(Math.min(availableWidth / width, availableHeight / height));
    };
    fit(slot.clientWidth, slot.clientHeight);
    const observer = new ResizeObserver(([entry]) => {
      fit(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(slot);
    return () => observer.disconnect();
  }, [width, height]);

  return (
    <div
      ref={frameSlot}
      className={
        isMobileView
          ? "relative h-full min-h-[500px] w-full flex-1 overflow-hidden bg-[#030812]"
          : "relative h-full min-h-[420px] w-full flex-1 overflow-hidden bg-[#030812]"
      }
    >
      <iframe
        key={role}
        name={`frostpulse-demo-${role}`}
        title={DEMO_ROLES[role].title}
        src={demoHref(role)}
        width={width}
        height={height}
        className="absolute left-1/2 top-1/2 block max-w-none border-0"
        style={{
          transform: `translate(-50%, -50%) scale(${scale})`,
          visibility: scale ? "visible" : "hidden",
        }}
      />
    </div>
  );
}

const sosSteps = ["SOS sent", "Responders alerted", "Accepted", "En route"] as const;

function SosProgress({ incident }: { incident: Incident | null }) {
  const history = incident?.timeline ?? [];
  const activeStep = !incident ? -1
    : incident.status === "EN_ROUTE" || history.some((item) => item.event === "EN_ROUTE") ? 3
    : incident.assignedVolunteer ? 2
    : history.some((item) => item.event === "RINGING_500M" || item.event === "ESCALATED_2KM") ? 1
    : 0;
  const closed = incident?.status === "RESOLVED" || incident?.status === "DECLINED";
  const summary = !incident ? "Waiting for a simulated SOS."
    : incident.status === "ESCALATED_2KM" ? "Expanded search to 2 km."
    : incident.status === "RESOLVED" ? "SOS closed."
    : incident.status === "DECLINED" ? "SOS declined."
    : incident.assignedVolunteer ? incident.assignedVolunteer.name
    : incident.status === "RINGING_500M" ? "Alerting responders within 500 m."
    : "SOS submitted.";

  return (
    <section aria-label="Simulated SOS progress" className="mb-3 rounded-xl border border-sky-300/20 bg-[#0c1d30] px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className="text-sm font-semibold text-white">SOS progress</h2>
        <p role="status" className="text-xs text-sky-100">{activeStep !== -1 && !closed ? sosSteps[activeStep] + " · " : ""}{summary}</p>
      </div>
      <ol className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {sosSteps.map((label, index) => (
          <li key={label} aria-current={!closed && index === activeStep ? "step" : undefined}
            className={`rounded-md border px-2 py-1 text-xs ${!closed && index === activeStep
              ? "border-sky-300/70 bg-sky-300/20 font-semibold text-sky-50"
              : index < activeStep || (closed && index === activeStep)
                ? "border-sky-400/20 bg-sky-950/70 text-sky-100"
                : "border-slate-700 text-slate-300"}`}>
            {label}
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function SandboxPage() {
  const [adminDesk, setAdminDesk] = useState<"hq" | "ward" | "camp">("hq");
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [bots, setBots] = useState<"smart" | "always">("smart");
  const [status, setStatus] = useState("");
  const [latestSos, setLatestSos] = useState<Incident | null>(null);
  useEffect(() => {
    const { simState } = readDb();
    setSpeed(simState.speed);
    setBots(simState.bots);
    const updateSos = () => {
      const world = readDb();
      const incident = world.incidents.find((item) => item.type === "SOS" &&
        Date.parse(item.createdAt) >= world.simState.startedAt);
      setLatestSos((previous) =>
        previous?.incidentId === incident?.incidentId && previous?.status === incident?.status
          && previous?.assignedVolunteer?.name === incident?.assignedVolunteer?.name
          ? previous : incident ?? null);
    };
    updateSos();
    const unsubscribe = subscribeMockBus(updateSos);
    const stopParticipation = startDemoParticipant(null);
    return () => { unsubscribe(); stopParticipation(); };
  }, []);

  const roles: Array<{ role: DemoRole; label: string }> = [
    { role: adminDesk, label: DEMO_ROLES[adminDesk].title },
    { role: "citizen", label: "Resident (SOS)" },
    { role: "volunteer", label: "Responder (0–500 m)" },
  ];
  function updateOptions(nextSpeed: 1 | 2, nextBots: "smart" | "always") {
    const world = readDb();
    world.simState = { ...world.simState, speed: nextSpeed, bots: nextBots };
    writeDb(world);
    setSpeed(nextSpeed);
    setBots(nextBots);
  }

  return (
    <main className="min-h-screen bg-[#060f1d] p-3 text-slate-100">
      <header className="mb-3 flex flex-wrap items-center gap-3">
        <Link href="/#portal" className="text-sm text-sky-300">FrostPulse</Link>
        <h1 className="text-lg font-semibold">Patna simulation</h1>
        <span className="rounded-full border border-slate-600 px-2 py-0.5 text-xs text-slate-200">Sample data</span>
        <div className="flex flex-wrap gap-2 text-xs [&>button]:rounded [&>button]:bg-slate-800 [&>button]:px-3 [&>button]:py-2">
          <button onClick={() => {
            mockResetDb(); setLatestSos(null); setSpeed(1); setBots("smart"); setStatus("Demo world reset.");
          }}>Reset world</button>
          <button onClick={() => {
            mockTriggerColdSnap({ zoneId: DEMO_ZONE, tempDropC: -11.4, newTempC: 4.5, visibilityM: 110, triggerSeniorCheckins: true });
            setStatus("Cold wave and senior check-in triggered.");
          }}>Trigger cold wave</button>
          <button onClick={() => {
            const [checkin] = mockTriggerZoneCheckin(DEMO_ZONE);
            mockNotifyTrustedContact(checkin.checkinId);
            setStatus("Missed check-in shared with the simulated trusted contact.");
          }}>Simulate missed check-in</button>
          <button onClick={() => {
            const citizen = makeMockJudgeUser("citizen");
            const { incident } = mockCreateSos({ userId: citizen.userId, reporterName: citizen.name, lat: citizen.lat,
              lon: citizen.lon, lang: "en", symptomNotes: "Severe shivering", demoFastMode: true });
            setLatestSos(incident);
            setStatus("");
          }} className="bg-sky-200! font-semibold text-slate-950 hover:bg-sky-100! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200">Simulate SOS</button>
          <button onClick={() => updateOptions(speed === 1 ? 2 : 1, bots)}>{speed}× speed</button>
          <button onClick={() => updateOptions(speed, bots === "smart" ? "always" : "smart")}>
            Bots · {bots === "smart" ? "Smart yield" : "Always on"}
          </button>
        </div>
        <p className="ml-auto text-xs text-sky-200" role="status">{status}</p>
      </header>
      <SosProgress incident={latestSos} />
      {/* 1 Row × 3 Columns: Wide Admin Stage (left) + Portrait Resident & Responder Phones (right) */}
      <div className="flex flex-col gap-3 lg:h-[calc(100dvh-10.5rem)] lg:min-h-[540px] lg:flex-row">
        {roles.map(({ role, label }, panelIndex) => {
          const isAdminPanel = panelIndex === 0;
          return (
            <section
              key={isAdminPanel ? "admin-stage" : role}
              className={
                isAdminPanel
                  ? "flex min-h-[460px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-700 lg:h-full"
                  : "flex min-h-[540px] shrink-0 flex-col overflow-hidden rounded-xl border border-slate-700 sm:mx-auto sm:w-[320px] lg:mx-0 lg:h-full lg:w-[clamp(245px,21vw,340px)]"
              }
            >
              <div className="flex shrink-0 items-center justify-between gap-2 bg-slate-900 px-3 py-2 text-xs sm:text-sm">
                <h2 className="truncate font-medium text-white">{label}</h2>
                <div className="flex items-center gap-2">
                  {isAdminPanel && (
                    <div className="flex items-center rounded-lg bg-slate-800 p-0.5 text-[11px]">
                      {(
                        [
                          { id: "hq", name: "HQ" },
                          { id: "ward", name: "Ward" },
                          { id: "camp", name: "Shelter" },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAdminDesk(tab.id)}
                          className={`rounded-md px-2 py-0.5 transition ${
                            adminDesk === tab.id
                              ? "bg-sky-500/25 font-medium text-sky-200"
                              : "text-slate-300 hover:text-white"
                          }`}
                        >
                          {tab.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {DEMO_AUTH && (
                    <Link href={demoHref(role)} target="_blank" className="shrink-0 text-xs text-sky-300">
                      Open
                    </Link>
                  )}
                </div>
              </div>
              <SandboxFrame role={role} />
            </section>
          );
        })}
      </div>
    </main>
  );
}
