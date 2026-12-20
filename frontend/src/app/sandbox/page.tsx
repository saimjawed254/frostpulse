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
  const width = isMobileView ? 390 : 1280;
  const height = isMobileView ? 844 : 800;

  useEffect(() => {
    const slot = frameSlot.current;
    if (!slot) return;

    const fit = (availableWidth: number, availableHeight: number) => {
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
    <div ref={frameSlot} className="relative aspect-[16/10] overflow-hidden bg-[#030812]">
      <iframe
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
  const [desk, setDesk] = useState<"hq" | "camp">("hq");
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [bots, setBots] = useState<"smart" | "always">("smart");
  const [status, setStatus] = useState("");
  const [latestSos, setLatestSos] = useState<Incident | null>(null);
  useEffect(() => {
    if (!DEMO_AUTH) return;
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

  if (!DEMO_AUTH) return <main className="p-8">Judge simulation is disabled. <Link href="/">Return home</Link></main>;

  const roles: DemoRole[] = ["citizen", "volunteer", "ward", desk];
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
      <div className="overflow-x-auto pb-2">
        <div className="mx-auto grid w-full min-w-[60rem] max-w-[max(60rem,calc((100dvh-13rem)*1.6))] grid-cols-2 gap-3">
          {roles.map((role, panelIndex) => (
            <section key={role} className="min-w-0 overflow-hidden rounded-xl border border-slate-700">
              <div className="flex items-center justify-between bg-slate-900 px-3 py-2 text-sm">
                <h2>{DEMO_ROLES[role].title}</h2>
                <div className="flex items-center gap-3">
                  {panelIndex === 3 && <button onClick={() => setDesk(desk === "hq" ? "camp" : "hq")}>
                    Switch to {desk === "hq" ? "Shelter desk" : "City HQ"}
                  </button>}
                  <Link href={demoHref(role)} target="_blank" className="text-sky-300">Open full view</Link>
                </div>
              </div>
              <SandboxFrame role={role} />
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
