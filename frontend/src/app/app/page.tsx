"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertOctagon, MapPin, PhoneIncoming, Shield } from "lucide-react";
import { api, loadStoredUser } from "@/lib/apiClient";
import { makeMockJudgeUser } from "@/lib/mockData";
import type { Incident, Shelter, UserProfile } from "@/types/frostpulse";

export default function UnifiedMobileAppPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile>(() => {
    const stored = loadStoredUser();
    return stored && stored.role === "member" ? stored : makeMockJudgeUser("citizen");
  });
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [activeSos, setActiveSos] = useState<Incident | null>(null);
  const [incomingCall, setIncomingCall] = useState<Incident | null>(null);

  useEffect(() => {
    api.shelters.list(user.lat, user.lon).then(setShelters);
  }, [user.lat, user.lon]);

  async function toggleDuty() {
    const next = !user.volunteerMode;
    const updated = await api.auth.toggleDuty({
      volunteerMode: next,
      available: next,
      lat: user.lat,
      lon: user.lon,
    });
    setUser(updated);
  }

  async function triggerSos() {
    const res = await api.incidents.createSos({
      userId: user.userId,
      lat: user.lat,
      lon: user.lon,
      lang: user.lang,
      symptomNotes: "Cold-wave emergency SOS",
      demoFastMode: true,
    });
    setActiveSos(res.incident);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 px-4 py-5">
      <header className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-3">
        <div>
          <div className="text-sm font-bold text-white">{user.name}</div>
          <div className="text-[11px] text-slate-400">{user.zoneId}</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleDuty}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              user.volunteerMode ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-300"
            }`}
          >
            Duty: {user.volunteerMode ? "ON" : "OFF"}
          </button>
          <button
            onClick={() => router.push("/admin")}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-300"
            title="Open Command Center"
          >
            <Shield className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Citizen SOS Hero */}
      <button
        onClick={triggerSos}
        className="flex flex-col items-center justify-center gap-2 rounded-3xl bg-rose-600 py-10 text-white shadow-lg shadow-rose-900/40 active:scale-95"
      >
        <AlertOctagon className="h-12 w-12" />
        <span className="text-xl font-extrabold">TAP FOR SOS</span>
        <span className="text-xs text-rose-100">Alerts volunteers within 500m & 2km</span>
      </button>

      {activeSos && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs">
          <div className="font-bold text-rose-300">Active SOS: {activeSos.incidentId}</div>
          <div className="mt-1 text-slate-200">Status: {activeSos.status}</div>
          <div className="mt-1 text-slate-400">{activeSos.triage.hindiVoiceScript}</div>
        </div>
      )}

      {user.volunteerMode && (
        <button
          onClick={() =>
            api.incidents.list("ACTIVE").then((list) => setIncomingCall(list[0] ?? null))
          }
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-300"
        >
          <PhoneIncoming className="h-4 w-4" /> Preview Incoming Volunteer Call UI
        </button>
      )}

      {/* Nearby Shelters */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="mb-2 text-xs font-semibold uppercase text-slate-400">
          Nearest Shelters & 24x7 Clinics
        </h2>
        <div className="space-y-2">
          {shelters.slice(0, 4).map((s) => (
            <div key={s.shelterId} className="flex items-center justify-between rounded-xl bg-slate-950 p-3 text-xs">
              <div>
                <div className="font-semibold text-white">{s.name}</div>
                <div className="text-slate-400">
                  {s.bedsOpen} beds · {s.blanketsOpen} blankets
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-cyan-400">
                <MapPin className="h-3.5 w-3.5" /> {s.distanceM ?? "--"}m
              </span>
            </div>
          ))}
        </div>
      </section>

      {incomingCall && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-slate-950 p-8 text-center">
          <div className="mt-8">
            <span className="rounded-full bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-300">
              0–500m FrostPulse AI Emergency Call
            </span>
            <h2 className="mt-4 text-2xl font-bold text-white">{incomingCall.reporterName}</h2>
            <p className="mt-2 text-sm text-slate-300">{incomingCall.triage.hindiVoiceScript}</p>
          </div>
          <div className="mb-8 flex w-full gap-4">
            <button
              onClick={() => setIncomingCall(null)}
              className="flex-1 rounded-2xl bg-rose-600 py-4 text-sm font-bold text-white"
            >
              Decline
            </button>
            <button
              onClick={async () => {
                await api.incidents.assign(incomingCall.incidentId, { volunteerId: user.userId });
                setIncomingCall(null);
              }}
              className="flex-1 rounded-2xl bg-emerald-600 py-4 text-sm font-bold text-white"
            >
              Accept Dispatch
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
