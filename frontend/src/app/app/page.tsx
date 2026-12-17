"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Navigation,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Radio,
  Shield,
  Volume2,
  X,
} from "lucide-react";
import { api, loadStoredUser } from "@/lib/apiClient";
import { makeMockJudgeUser } from "@/lib/mockData";
import { speakBrief, startRingtone, stopSpeech } from "@/lib/voicePlayer";
import { connectRealtime } from "@/lib/wsClient";
import type {
  CheckIn,
  Incident,
  PreferredLang,
  Shelter,
  UserProfile,
  Zone,
} from "@/types/frostpulse";

const COPY = {
  en: {
    sosTitle: "TAP FOR SOS",
    sosSub: "Alerts volunteers within 500m & 2km",
    canceling: "Sending SOS in",
    cancelBtn: "Cancel SOS",
    reportBtn: "Report Unhoused Person",
    sheltersTitle: "Nearest Shelters & 24x7 Clinics",
    safeBtn: "I'm Safe",
    runnerBtn: "Need Meds / Blanket Runner",
    dutyOn: "ON DUTY · Listening within 2km",
    dutyOff: "CITIZEN MODE",
    directions: "Directions",
  },
  hi: {
    sosTitle: "आपातकालीन SOS दबाएँ",
    sosSub: "500 मीटर और 2 किमी के स्वयंसेवकों को तुरंत कॉल जाता है",
    canceling: "SOS भेजा जा रहा है",
    cancelBtn: "रद्द करें",
    reportBtn: "बेघर व्यक्ति की सूचना दें",
    sheltersTitle: "नजदीकी रैन बसेरा और 24x7 क्लिनिक",
    safeBtn: "मैं ठीक हूँ",
    runnerBtn: "दवा / कंबल सहायता चाहिए",
    dutyOn: "ड्यूटी चालू · 2 किमी अलर्ट सक्रिय",
    dutyOff: "नागरिक सुरक्षा मोड",
    directions: "रास्ता देखें",
  },
};

const SYMPTOMS = [
  "Chest Tightness",
  "Breathing Trouble",
  "Severe Shivering",
  "Fall / Injury",
];

export default function UnifiedMobileAppPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile>(() => {
    const stored = loadStoredUser();
    return stored && stored.role === "member" ? stored : makeMockJudgeUser("citizen");
  });

  const [zones, setZones] = useState<Zone[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [checkins, setCheckins] = useState<CheckIn[]>([]);

  const [symptom, setSymptom] = useState("Chest Tightness");
  const [sosNotes, setSosNotes] = useState("");
  const [countdown, setCountdown] = useState<number | null>(null);
  const [activeSosId, setActiveSosId] = useState<string | null>(null);

  // Unhoused Report Modal
  const [reportOpen, setReportOpen] = useState(false);
  const [peopleCount, setPeopleCount] = useState(2);
  const [needsBlanket, setNeedsBlanket] = useState(true);
  const [needsMedical, setNeedsMedical] = useState(false);
  const [reportNotes, setReportNotes] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [recommendedShelter, setRecommendedShelter] = useState<Shelter | null>(null);

  // Volunteer WhatsApp-Style Incoming Call Overlay
  const [incomingCall, setIncomingCall] = useState<Incident | null>(null);
  const [callAnswered, setCallAnswered] = useState(false);
  const stopRingRef = useRef<(() => void) | null>(null);
  const seenCallIdsRef = useRef<Set<string>>(new Set());

  const t = COPY[user.lang];

  const refreshData = useCallback(async () => {
    const [z, s, inc, chk] = await Promise.all([
      api.zones.list(),
      api.shelters.list(user.lat, user.lon),
      api.incidents.list("ACTIVE"),
      api.checkins.list(user.zoneId),
    ]);
    setZones(z);
    setShelters(s);
    setIncidents(inc);
    setCheckins(chk);
  }, [user.lat, user.lon, user.zoneId]);

  useEffect(() => {
    refreshData();
    return connectRealtime(
      { userId: user.userId, role: "member" },
      (msg) => {
        refreshData();
        if (
          user.volunteerMode &&
          (msg.event === "VOICE_CALL_INCOMING" || msg.event === "ESCALATION_2KM")
        ) {
          const inc = msg.payload as Incident;
          if (
            inc?.incidentId &&
            inc.reporterId !== user.userId &&
            !inc.assignedVolunteer &&
            !seenCallIdsRef.current.has(`${inc.incidentId}_${msg.event}`)
          ) {
            seenCallIdsRef.current.add(`${inc.incidentId}_${msg.event}`);
            setIncomingCall(inc);
            setCallAnswered(false);
          }
        }
        if (msg.event === "CHECKIN_ALERT" && !user.volunteerMode) {
          const chk = msg.payload as CheckIn;
          if (chk?.zoneId === user.zoneId) {
            speakBrief(
              user.lang === "hi" ? chk.hindiScript : chk.englishScript,
              user.lang,
              chk.audioUrl
            );
          }
        }
      },
      refreshData
    );
  }, [user.userId, user.volunteerMode, user.zoneId, user.lang, refreshData]);

  // Ringtone lifecycle when incomingCall modal is open and unanswered
  useEffect(() => {
    if (incomingCall && !callAnswered) {
      stopRingRef.current = startRingtone();
    } else {
      stopRingRef.current?.();
      stopRingRef.current = null;
    }
    return () => {
      stopRingRef.current?.();
      stopRingRef.current = null;
    };
  }, [incomingCall, callAnswered]);

  // 3-second SOS safety countdown
  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      (async () => {
        const res = await api.incidents.createSos({
          userId: user.userId,
          reporterName: user.name,
          lat: user.lat,
          lon: user.lon,
          lang: user.lang,
          symptomNotes: sosNotes ? `${symptom} — ${sosNotes}` : symptom,
          demoFastMode: true,
        });
        setActiveSosId(res.incident.incidentId);
        speakBrief(
          user.lang === "hi"
            ? "सहायता भेजी जा रही है, कृपया शांत रहें। नजदीकी स्वयंसेवकों को सूचना दे दी गई है।"
            : "Help is being dispatched. Please stay calm and remain indoors.",
          user.lang
        );
        await refreshData();
      })();
      return;
    }
    const id = setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(id);
  }, [countdown, user, symptom, sosNotes, refreshData]);

  const currentZone = useMemo(
    () => zones.find((z) => z.zoneId === user.zoneId) || zones[0],
    [zones, user.zoneId]
  );

  const pendingCheckin = useMemo(
    () => checkins.find((c) => c.status === "PENDING"),
    [checkins]
  );

  const activeSos = useMemo(
    () =>
      incidents.find(
        (i) =>
          (activeSosId && i.incidentId === activeSosId) ||
          (i.reporterId === user.userId && i.status !== "RESOLVED")
      ) || null,
    [incidents, activeSosId, user.userId]
  );

  const activeMission = useMemo(
    () =>
      user.volunteerMode
        ? incidents.find(
            (i) => i.assignedVolunteer?.userId === user.userId && i.status !== "RESOLVED"
          ) || null
        : null,
    [incidents, user.volunteerMode, user.userId]
  );

  const openAlertsForVolunteer = useMemo(
    () =>
      incidents.filter(
        (i) =>
          i.reporterId !== user.userId &&
          !i.assignedVolunteer &&
          i.status !== "RESOLVED"
      ),
    [incidents, user.userId]
  );

  async function toggleDuty() {
    const next = !user.volunteerMode;
    const updated = await api.auth.toggleDuty({
      volunteerMode: next,
      available: next,
      lat: user.lat,
      lon: user.lon,
    });
    setUser(updated);
    await refreshData();
  }

  async function changeWardLocation(zoneId: string) {
    const z = zones.find((zn) => zn.zoneId === zoneId);
    if (!z) return;
    const { user: updated } = await api.auth.updateProfile({
      zoneId: z.zoneId,
      lat: z.lat + 0.0005,
      lon: z.lon + 0.0005,
    });
    setUser(updated);
    await refreshData();
  }

  async function switchJudgeMode(persona: "citizen" | "volunteer" | "admin") {
    const res = await api.auth.judgeLogin(persona);
    if (persona === "admin") {
      router.push("/admin");
      return;
    }
    setUser(res.user);
    setActiveSosId(null);
    setIncomingCall(null);
    await refreshData();
  }

  async function handleCheckinRespond(response: "OK" | "NEED_RUNNER") {
    if (!pendingCheckin) return;
    stopSpeech();
    await api.checkins.respond(pendingCheckin.checkinId, {
      response,
      needType: response === "NEED_RUNNER" ? "BP Meds & Thermal Blanket" : undefined,
    });
    await refreshData();
  }

  async function submitUnhousedReport(e: React.FormEvent) {
    e.preventDefault();
    const res = await api.reports.unhoused({
      reporterId: user.userId,
      reporterName: user.name,
      lat: user.lat,
      lon: user.lon,
      peopleCount,
      needsBlanket,
      needsMedical,
      notes: reportNotes,
      photoPreviewUrl: photoPreview,
    });
    setRecommendedShelter(res.nearestShelter);
    setReportOpen(false);
    setReportNotes("");
    await refreshData();
  }

  function handleAnswerCall() {
    if (!incomingCall) return;
    setCallAnswered(true);
    stopRingRef.current?.();
    const script =
      user.lang === "hi"
        ? incomingCall.triage.hindiVoiceScript
        : incomingCall.triage.englishVoiceScript;
    speakBrief(script, user.lang, incomingCall.audioUrl);
  }

  async function handleAcceptCall(inc: Incident) {
    stopSpeech();
    stopRingRef.current?.();
    await api.incidents.assign(inc.incidentId, { volunteerId: user.userId });
    setIncomingCall(null);
    setCallAnswered(false);
    await refreshData();
  }

  async function handleDeclineCall() {
    stopSpeech();
    stopRingRef.current?.();
    setIncomingCall(null);
    setCallAnswered(false);
  }

  const mapsLink = (lat: number, lon: number) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-3.5 bg-[#060507] px-4 py-4 text-stone-100">
      {/* Judge Multi-Tab Quick-Switch Strip */}
      <div className="flex items-center justify-between gap-1.5 rounded-xl border border-amber-500/25 bg-[#120e0b] px-2.5 py-1.5 font-mono text-[10px]">
        <span className="text-amber-300">TAB ROLE:</span>
        <div className="flex gap-1">
          <button
            onClick={() => switchJudgeMode("citizen")}
            className={`rounded px-2 py-0.5 ${
              !user.volunteerMode ? "bg-red-600 text-white" : "text-stone-400 hover:text-white"
            }`}
          >
            Citizen
          </button>
          <button
            onClick={() => switchJudgeMode("volunteer")}
            className={`rounded px-2 py-0.5 ${
              user.volunteerMode ? "bg-amber-500 text-black font-bold" : "text-stone-400 hover:text-white"
            }`}
          >
            Volunteer
          </button>
          <button
            onClick={() => switchJudgeMode("admin")}
            className="rounded border border-stone-700 px-2 py-0.5 text-stone-300 hover:text-white"
          >
            Admin
          </button>
        </div>
      </div>

      {/* Top User & Weather Bar */}
      <header className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-white">{user.name}</div>
            <div className="font-mono text-[10px] text-amber-300">
              {user.volunteerMode ? t.dutyOn : t.dutyOff}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                setUser((u) => ({ ...u, lang: (u.lang === "hi" ? "en" : "hi") as PreferredLang }))
              }
              className="rounded-lg border border-stone-700 px-2 py-1 font-mono text-[10px] text-stone-200"
            >
              {user.lang === "hi" ? "EN" : "हिन्दी"}
            </button>
            <button
              onClick={toggleDuty}
              className={`rounded-full px-3 py-1 font-mono text-[11px] font-bold transition ${
                user.volunteerMode
                  ? "bg-amber-500 text-black"
                  : "border border-stone-700 bg-stone-900 text-stone-300"
              }`}
            >
              Duty: {user.volunteerMode ? "ON" : "OFF"}
            </button>
            <button
              onClick={() => router.push("/admin")}
              className="rounded-lg border border-stone-700 p-1.5 text-stone-300"
              title="Command Center"
            >
              <Shield className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Ward Weather + GPS Fallback Selector */}
        <div className="mt-2.5 flex items-center justify-between border-t border-stone-800/80 pt-2.5 font-mono text-[10.5px]">
          <select
            value={user.zoneId}
            onChange={(e) => changeWardLocation(e.target.value)}
            aria-label="Simulated Ward GPS"
            className="rounded border border-stone-800 bg-black/50 px-2 py-1 text-stone-200"
          >
            {zones.map((z) => (
              <option key={z.zoneId} value={z.zoneId}>
                {z.name} ({z.tempC}°C)
              </option>
            ))}
          </select>
          {currentZone && (
            <span
              className={
                currentZone.riskLevel === "CRITICAL" ? "font-bold text-red-400" : "text-amber-300"
              }
            >
              ΔT {currentZone.deltaT6h}°C · Fog {currentZone.visibilityM}m
            </span>
          )}
        </div>
      </header>

      {/* LOOP 1: PROACTIVE COLD-SNAP CHECK-IN BANNER */}
      {!user.volunteerMode && pendingCheckin && (
        <section className="rounded-2xl border border-amber-500/45 bg-amber-950/30 p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold text-amber-300">
              PROACTIVE COLD-SNAP CHECK-IN
            </span>
            <button
              onClick={() =>
                speakBrief(
                  user.lang === "hi" ? pendingCheckin.hindiScript : pendingCheckin.englishScript,
                  user.lang,
                  pendingCheckin.audioUrl
                )
              }
              className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-2 py-0.5 font-mono text-[10px] text-amber-200"
            >
              <Volume2 className="h-3 w-3" /> Listen
            </button>
          </div>
          <p className="mt-1.5 text-xs text-stone-200">
            {user.lang === "hi" ? pendingCheckin.hindiScript : pendingCheckin.englishScript}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-semibold">
            <button
              onClick={() => handleCheckinRespond("OK")}
              className="rounded-xl border border-emerald-500/40 bg-emerald-600/20 py-2 text-emerald-200"
            >
              {t.safeBtn}
            </button>
            <button
              onClick={() => handleCheckinRespond("NEED_RUNNER")}
              className="rounded-xl border border-amber-500/50 bg-amber-600/25 py-2 text-amber-200"
            >
              {t.runnerBtn}
            </button>
          </div>
        </section>
      )}

      {/* VOLUNTEER ACTIVE MISSION (Duty ON) */}
      {user.volunteerMode && activeMission && (
        <section className="rounded-2xl border border-amber-400/50 bg-amber-950/25 p-4">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="font-bold text-amber-300">
              ACTIVE MISSION // {activeMission.incidentId.toUpperCase()}
            </span>
            <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-red-300">
              {activeMission.status}
            </span>
          </div>
          <h2 className="mt-1.5 text-base font-bold text-white">{activeMission.reporterName}</h2>
          <p className="mt-0.5 text-xs text-stone-300">{activeMission.notes}</p>
          <ul className="mt-2 space-y-1 font-mono text-[10.5px] text-stone-300">
            {activeMission.triage.checklist.map((c, idx) => (
              <li key={idx}>0{idx + 1}. {c}</li>
            ))}
          </ul>
          {activeMission.targetShelterName && (
            <div className="mt-2.5 rounded-xl border border-amber-500/25 bg-black/40 p-2.5 font-mono text-[10.5px]">
              <div className="text-amber-300">
                CAMP ORDER: {activeMission.targetShelterName} ({activeMission.campStatus})
              </div>
              {activeMission.reliefItems && activeMission.reliefItems.length > 0 && (
                <div className="text-stone-300">Items: {activeMission.reliefItems.join(", ")}</div>
              )}
            </div>
          )}
          <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-[11px] font-semibold">
            <a
              href={mapsLink(activeMission.lat, activeMission.lon)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-stone-700 bg-black/50 py-2 text-stone-200"
            >
              <Navigation className="h-3.5 w-3.5" /> Map
            </a>
            <button
              onClick={() =>
                api.incidents
                  .updateStatus(activeMission.incidentId, {
                    status: "EN_ROUTE",
                    actorId: user.userId,
                    note: `${user.name} is en route`,
                  })
                  .then(refreshData)
              }
              className="rounded-xl border border-amber-500/40 bg-amber-500/20 py-2 text-amber-200"
            >
              En Route
            </button>
            <button
              onClick={() =>
                api.incidents
                  .updateStatus(activeMission.incidentId, {
                    status: "RESOLVED",
                    actorId: user.userId,
                    note: "Patient assisted & stabilized",
                  })
                  .then(refreshData)
              }
              className="rounded-xl bg-emerald-600 py-2 text-white"
            >
              Resolved
            </button>
          </div>
        </section>
      )}

      {/* VOLUNTEER STANDBY ALERTS QUEUE (Duty ON) */}
      {user.volunteerMode && !activeMission && (
        <section className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3.5">
          <div className="flex items-center justify-between font-mono text-[10px] text-amber-300">
            <span className="inline-flex items-center gap-1.5">
              <Radio className="h-3.5 w-3.5 animate-pulse text-red-400" />
              NEARBY DISPATCH RADAR ({openAlertsForVolunteer.length})
            </span>
          </div>
          {openAlertsForVolunteer.length === 0 ? (
            <p className="mt-2 text-xs text-stone-400">
              Standing by. Incoming 0–500m SOS calls will ring automatically on this screen.
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              {openAlertsForVolunteer.map((inc) => (
                <div
                  key={inc.incidentId}
                  className="flex items-center justify-between rounded-xl border border-stone-800 bg-black/40 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">
                      [{inc.type}] {inc.reporterName}
                    </div>
                    <div className="font-mono text-[10px] text-stone-400">
                      {inc.zoneName} · {inc.status} · SEV {inc.triage.severityScore}/10
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setIncomingCall(inc);
                      setCallAnswered(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 font-mono text-[10px] font-bold text-white"
                  >
                    <PhoneIncoming className="h-3 w-3" /> Ring
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* CITIZEN SOS HERO + SYMPTOM CHIPS */}
      <div className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SYMPTOMS.map((s) => (
            <button
              key={s}
              onClick={() => setSymptom(s)}
              className={`rounded-full px-2.5 py-1 font-mono text-[10px] ${
                symptom === s
                  ? "bg-red-600 text-white"
                  : "border border-stone-700 text-stone-300"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <input
          value={sosNotes}
          onChange={(e) => setSosNotes(e.target.value)}
          placeholder="Optional note (floor, landmark, medication)..."
          className="mb-2.5 w-full rounded-xl border border-stone-800 bg-black/40 px-3 py-2 text-xs text-stone-200 focus:border-red-500 focus:outline-none"
        />

        {countdown !== null ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-red-500 bg-red-950/50 py-6">
            <div className="font-mono text-2xl font-bold text-red-300">
              {t.canceling} {countdown}s...
            </div>
            <button
              onClick={() => setCountdown(null)}
              className="rounded-xl bg-stone-800 px-5 py-2 text-xs font-semibold text-white"
            >
              {t.cancelBtn}
            </button>
          </div>
        ) : (
          <button
            onClick={() => setCountdown(3)}
            className="flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl bg-red-600 py-7 text-white shadow-lg shadow-red-950/50 active:scale-95"
          >
            <AlertOctagon className="h-10 w-10" />
            <span className="text-lg font-extrabold">{t.sosTitle}</span>
            <span className="text-[11px] text-red-100">{t.sosSub}</span>
          </button>
        )}
      </div>

      {/* LIVE CITIZEN SOS TRACKER */}
      {activeSos && (
        <section className="rounded-2xl border border-red-500/45 bg-red-950/25 p-3.5 text-xs">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="font-bold text-red-300">
              LIVE SOS // {activeSos.incidentId.toUpperCase()}
            </span>
            <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-200">
              {activeSos.status}
            </span>
          </div>
          {activeSos.assignedVolunteer ? (
            <div className="mt-2 flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                <strong>{activeSos.assignedVolunteer.name}</strong> dispatched (
                {activeSos.assignedVolunteer.etaMin ?? 2} min ETA)
              </span>
            </div>
          ) : (
            <div className="mt-1.5 text-stone-300">
              {activeSos.status === "ESCALATED_2KM"
                ? "Broadcasted to 2km volunteer & NGO network."
                : "Ringing closest volunteers within 500m (auto-escalates to 2km in 8s)..."}
            </div>
          )}
        </section>
      )}

      {/* REPORT UNHOUSED CTA + RECOMMENDED SHELTER FEEDBACK */}
      <button
        onClick={() => setReportOpen(true)}
        className="flex items-center justify-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/15 py-3 text-xs font-semibold text-amber-200"
      >
        <MapPin className="h-4 w-4" /> {t.reportBtn}
      </button>

      {recommendedShelter && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-xs">
          <div className="font-mono text-[10px] font-bold text-emerald-300">
            NEAREST OPEN SHELTER MATCHED
          </div>
          <div className="mt-1 font-semibold text-white">{recommendedShelter.name}</div>
          <div className="text-stone-300">
            {recommendedShelter.bedsOpen} beds open · {recommendedShelter.distanceM}m away
          </div>
          <a
            href={mapsLink(recommendedShelter.lat, recommendedShelter.lon)}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 font-mono text-[10.5px] text-amber-300 underline"
          >
            Open Google Maps <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {/* NEAREST SHELTERS & 24x7 CLINICS */}
      <section className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3.5">
        <h2 className="mb-2.5 font-mono text-[10.5px] font-semibold uppercase text-stone-400">
          {t.sheltersTitle}
        </h2>
        <div className="space-y-2">
          {shelters.slice(0, 4).map((s) => (
            <div
              key={s.shelterId}
              className="flex items-center justify-between rounded-xl border border-stone-800/80 bg-black/40 p-2.5 text-xs"
            >
              <div>
                <div className="font-semibold text-white">{s.name}</div>
                <div className="font-mono text-[10px] text-stone-400">
                  {s.bedsOpen} beds · {s.blanketsOpen} blankets
                  {currentZone?.fogWarning ? " · Fog caution" : ""}
                </div>
              </div>
              <a
                href={mapsLink(s.lat, s.lon)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 px-2 py-1 font-mono text-[10px] text-amber-300"
              >
                {s.distanceM ?? "--"}m <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* UNHOUSED PERSON PIN-DROP MODAL */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <form
            onSubmit={submitUnhousedReport}
            className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#120e0b] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Report Unhoused Individual</h2>
              <button type="button" onClick={() => setReportOpen(false)}>
                <X className="h-4 w-4 text-stone-400" />
              </button>
            </div>
            <div className="mt-3 space-y-3 text-xs">
              <label className="block">
                <span className="text-stone-400">People Count</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={peopleCount}
                  onChange={(e) => setPeopleCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-stone-700 bg-black/50 px-3 py-2"
                />
              </label>
              <div className="flex gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={needsBlanket}
                    onChange={(e) => setNeedsBlanket(e.target.checked)}
                  />
                  Needs Blanket
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={needsMedical}
                    onChange={(e) => setNeedsMedical(e.target.checked)}
                  />
                  Needs Medical Aid
                </label>
              </div>
              <textarea
                rows={2}
                placeholder="Landmark / condition details..."
                value={reportNotes}
                onChange={(e) => setReportNotes(e.target.value)}
                className="w-full rounded-lg border border-stone-700 bg-black/50 px-3 py-2"
              />
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-stone-700 px-3 py-2 text-stone-300">
                <Camera className="h-4 w-4 text-amber-300" />
                <span>{photoPreview ? "Photo attached (ready)" : "Attach optional photo"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = () => setPhotoPreview(String(reader.result));
                      reader.readAsDataURL(file);
                    }
                  }}
                />
              </label>
            </div>
            <button
              type="submit"
              className="mt-4 w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-black"
            >
              Submit Pin & Find Nearest Shelter
            </button>
          </form>
        </div>
      )}

      {/* WHATSAPP-STYLE IN-APP INCOMING AI VOICE CALL OVERLAY */}
      {incomingCall && (
        <div className="fixed inset-0 z-50 flex flex-col justify-between bg-[#090606] p-7 text-center">
          <div className="mt-6">
            <span className="rounded-full border border-red-500/50 bg-red-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-red-300">
              {incomingCall.status === "ESCALATED_2KM"
                ? "2KM ESCALATED EMERGENCY CALL"
                : "0–500M FROSTPULSE AI VOICE CALL"}
            </span>
            <h2 className="mt-5 text-2xl font-bold text-white">{incomingCall.reporterName}</h2>
            <p className="mt-1 font-mono text-xs text-amber-300">
              {incomingCall.zoneName} · Severity {incomingCall.triage.severityScore}/10
            </p>
            <div className="mt-5 rounded-2xl border border-stone-800 bg-black/50 p-4 text-left text-xs text-stone-200">
              <div className="mb-1.5 font-mono text-[10px] font-bold text-amber-300">
                {callAnswered ? "SPEAKING AI TRIAGE BRIEF" : "TAP ANSWER TO HEAR AI TRIAGE"}
              </div>
              <p>
                {user.lang === "hi"
                  ? incomingCall.triage.hindiVoiceScript
                  : incomingCall.triage.englishVoiceScript}
              </p>
              {callAnswered && (
                <ul className="mt-3 space-y-1 border-t border-stone-800 pt-2 font-mono text-[10.5px] text-stone-400">
                  {incomingCall.triage.checklist.map((c, idx) => (
                    <li key={idx}>0{idx + 1}. {c}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="mb-6 flex w-full gap-3">
            <button
              onClick={handleDeclineCall}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-red-600 py-4 text-sm font-bold text-white"
            >
              <PhoneOff className="h-4 w-4" /> Decline
            </button>
            {!callAnswered ? (
              <button
                onClick={handleAnswerCall}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-sm font-bold text-white"
              >
                <Phone className="h-4 w-4" /> Answer & Listen
              </button>
            ) : (
              <button
                onClick={() => handleAcceptCall(incomingCall)}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-amber-500 py-4 text-sm font-bold text-black"
              >
                <CheckCircle2 className="h-4 w-4" /> Accept Dispatch
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
