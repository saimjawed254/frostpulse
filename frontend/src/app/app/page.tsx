"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  Bell,
  Camera,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  PhoneOff,
  Plus,
  Settings,
  Shield,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { api, DEMO_AUTH, LIVE_ENDPOINTS, loadStoredUser } from "@/lib/apiClient";
import SignOutButton from "@/components/SignOutButton";
import { makeMockJudgeUser } from "@/lib/mockData";
import { speakBrief, speakRemoteBrief, startRingtone, stopSpeech } from "@/lib/voicePlayer";
import { connectRealtime } from "@/lib/wsClient";
import type {
  BroadcastAlert,
  CheckIn,
  HealthCondition,
  Incident,
  Shelter,
  TrustedContact,
  UserProfile,
  Zone,
} from "@/types/frostpulse";

const UserLiveMap = dynamic(() => import("@/components/UserLiveMap"), { ssr: false });

const OPTIONAL_SYMPTOMS = [
  "Chest Tightness",
  "Breathing Trouble",
  "Accident / Fall",
  "Severe Shivering",
];

const CONDITION_OPTIONS: { id: HealthCondition; label: string }[] = [
  { id: "HYPERTENSION", label: "Blood Pressure" },
  { id: "HEART_DISEASE", label: "Heart Condition" },
  { id: "ASTHMA_COPD", label: "Asthma / Breathing" },
  { id: "DIABETES", label: "Diabetes" },
  { id: "MOBILITY_IMPAIRED", label: "Mobility Aid" },
  { id: "LIVING_ALONE", label: "Living Alone" },
];

export default function UnifiedMemberAppPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile>(() => {
    const stored = loadStoredUser();
    return stored && stored.role === "member" ? stored : makeMockJudgeUser("citizen");
  });

  const [zones, setZones] = useState<Zone[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [allIncidents, setAllIncidents] = useState<Incident[]>([]);
  const [checkins, setCheckins] = useState<CheckIn[]>([]);
  const [weatherBroadcast, setWeatherBroadcast] = useState<string | null>(null);
  const [checkinError, setCheckinError] = useState("");
  const [liveBroadcast, setLiveBroadcast] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<string>("Location active");

  // SOS defaults strictly to "Emergency" unless user optionally taps a chip
  const [selectedSymptom, setSelectedSymptom] = useState<string | null>(null);
  const [sosNotes, setSosNotes] = useState("");
  const [countdown, setCountdown] = useState<number | null>(null);
  const [activeSosId, setActiveSosId] = useState<string | null>(null);

  // Unhoused Person in Need Modal
  const [reportOpen, setReportOpen] = useState(false);
  const [peopleCount, setPeopleCount] = useState(2);
  const [needsBlanket, setNeedsBlanket] = useState(true);
  const [needsMedical, setNeedsMedical] = useState(false);
  const [reportNotes, setReportNotes] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [recommendedShelter, setRecommendedShelter] = useState<Shelter | null>(null);

  // Settings Modal (Profile, Trusted Contacts, Medical Instructions, Alert Availability)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editName, setEditName] = useState(user.name);
  const [editPhone, setEditPhone] = useState(user.phone || "");
  const [editAge, setEditAge] = useState(String(user.age ?? ""));
  const [editConditions, setEditConditions] = useState<HealthCondition[]>(user.conditions || []);
  const [editMedNotes, setEditMedNotes] = useState(user.medicalInstructions || "");
  const [editContacts, setEditContacts] = useState<TrustedContact[]>(user.trustedContacts || []);
  const [editAlertsOn, setEditAlertsOn] = useState(user.available);
  const [newContactName, setNewContactName] = useState("");
  const [newContactRel, setNewContactRel] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [settingsSavedMsg, setSettingsSavedMsg] = useState(false);

  // Forceful Top-Half Incoming Call Popup (for nearby responders within 500m / escalated)
  const [incomingCall, setIncomingCall] = useState<Incident | null>(null);
  const [callAnswered, setCallAnswered] = useState(false);
  const stopRingRef = useRef<(() => void) | null>(null);
  const seenCallIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => () => stopSpeech(), []);

  const refreshData = useCallback(async () => {
    const [z, s, activeInc, allInc, chk, advisories] = await Promise.all([
      api.zones.list(),
      api.shelters.list(user.lat, user.lon),
      api.incidents.list("ACTIVE"),
      api.incidents.list("ALL"),
      api.checkins.list(user.zoneId),
      LIVE_ENDPOINTS.zones ? api.broadcasts.list() : Promise.resolve([]),
    ]);
    setZones(z);
    setShelters(s);
    setIncidents(activeInc);
    setAllIncidents(allInc);
    setCheckins(chk);
    setWeatherBroadcast(advisories[0]?.message ?? null);
  }, [user.lat, user.lon, user.zoneId]);

  useEffect(() => {
    refreshData();
    return connectRealtime(
      { userId: user.userId, role: "member" },
      (msg) => {
        refreshData();
        if (
          user.available &&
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
          if (msg.event === "ESCALATION_2KM" && inc?.incidentId) {
            setLiveBroadcast(
              `URGENT BROADCAST: ${inc.reporterName} in ${inc.zoneName} needs immediate help nearby.`
            );
          }
        }
        if (msg.event === "ZONE_ALERT") {
          const z = msg.payload as Zone;
          if (z?.name) {
            setLiveBroadcast(
              `WEATHER ALERT: ${z.name} dropped to ${z.tempC}°C (ΔT ${z.deltaT6h}°C) · Fog visibility ${z.visibilityM}m.`
            );
          }
        }
        if (msg.event === "CHECKIN_ALERT") {
          const chk = msg.payload as CheckIn;
          if (chk?.zoneId === user.zoneId) {
            setLiveBroadcast(`CHECK-IN: ${chk.englishScript}`);
            speakBrief(chk.englishScript, "en", chk.audioUrl);
          }
        }
        if (msg.event === "BROADCAST_ALERT") {
          const brd = msg.payload as BroadcastAlert;
          if (brd && (!brd.zoneId || brd.zoneId === user.zoneId)) {
            setLiveBroadcast(`${brd.senderTier} ${brd.severity}: ${brd.message}`);
          }
        }
      },
      refreshData
    );
  }, [user.userId, user.available, user.zoneId, refreshData]);

  // Incoming call ringtone lifecycle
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
        const label = selectedSymptom
          ? sosNotes
            ? `${selectedSymptom} — ${sosNotes}`
            : selectedSymptom
          : sosNotes
          ? `Emergency — ${sosNotes}`
          : "Emergency";

        const res = await api.incidents.createSos({
          userId: user.userId,
          reporterName: user.name,
          lat: user.lat,
          lon: user.lon,
          lang: "en",
          symptomNotes: label,
          demoFastMode: true,
        });
        setActiveSosId(res.incident.incidentId);
        speakBrief(
          "Help is being alerted near you. Please stay calm and remain in a safe spot.",
          "en"
        );
        await refreshData();
      })();
      return;
    }
    const id = setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(id);
  }, [countdown, user, selectedSymptom, sosNotes, refreshData]);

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
      incidents.find(
        (i) => i.assignedVolunteer?.userId === user.userId && i.status !== "RESOLVED"
      ) || null,
    [incidents, user.userId]
  );

  const unattendedAndRecent = useMemo(
    () =>
      allIncidents
        .filter((i) => i.reporterId !== user.userId)
        .slice(0, 6),
    [allIncidents, user.userId]
  );

  function syncLocation() {
    setSyncStatus("Syncing GPS...");
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      applySyncedCoords(user.lat, user.lon, "GPS simulated (Delhi)");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        // If tester is far outside Delhi NCR, snap gently to current Delhi demo zone while noting real GPS read
        const inDelhi = lat > 28.35 && lat < 28.95 && lon > 76.75 && lon < 77.55;
        if (inDelhi) {
          await applySyncedCoords(lat, lon, "GPS synced live");
        } else {
          await applySyncedCoords(user.lat, user.lon, "Synced (Delhi Demo Area)");
        }
      },
      async () => {
        await applySyncedCoords(user.lat, user.lon, "Synced (Fallback Delhi GPS)");
      },
      { enableHighAccuracy: true, timeout: 4000 }
    );
  }

  async function applySyncedCoords(lat: number, lon: number, label: string) {
    const updated = await api.auth.toggleDuty({
      volunteerMode: true,
      available: user.available,
      lat,
      lon,
    });
    setUser(updated);
    setSyncStatus(label);
    await refreshData();
  }

  async function switchJudgePersona(persona: "citizen" | "volunteer" | "admin") {
    const res = await api.auth.judgeLogin(persona);
    if (persona === "admin") {
      router.push("/admin");
      return;
    }
    setUser(res.user);
    setEditName(res.user.name);
    setEditPhone(res.user.phone || "");
    setEditAge(String(res.user.age ?? ""));
    setEditConditions(res.user.conditions || []);
    setEditMedNotes(res.user.medicalInstructions || "");
    setEditContacts(res.user.trustedContacts || []);
    setEditAlertsOn(res.user.available);
    setActiveSosId(null);
    setIncomingCall(null);
    await refreshData();
  }

  async function handleCheckinRespond(response: "OK" | "NEED_RUNNER") {
    if (!pendingCheckin) return;
    stopSpeech();
    setCheckinError("");
    try {
      await api.checkins.respond(pendingCheckin.checkinId, {
        response,
        needType: response === "NEED_RUNNER" ? "Meds & Thermal Blanket" : undefined,
      });
      await refreshData();
    } catch (error) {
      setCheckinError(error instanceof Error ? error.message : "Unable to submit your check-in.");
    }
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

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const { user: updated } = await api.auth.updateProfile({
      name: editName.trim() || user.name,
      phone: editPhone.trim(),
      age: Number(editAge) || undefined,
      conditions: editConditions,
      medicalInstructions: editMedNotes.trim(),
      trustedContacts: editContacts,
      volunteerMode: true,
      available: editAlertsOn,
    });
    setUser(updated);
    setSettingsSavedMsg(true);
    setTimeout(() => {
      setSettingsSavedMsg(false);
      setSettingsOpen(false);
    }, 650);
    await refreshData();
  }

  function addTrustedContact() {
    if (!newContactName.trim() || !newContactPhone.trim()) return;
    setEditContacts((prev) => [
      ...prev,
      {
        contactId: `tc_${Math.random().toString(16).slice(2, 6)}`,
        name: newContactName.trim(),
        relation: newContactRel.trim() || "Family",
        phone: newContactPhone.trim(),
      },
    ]);
    setNewContactName("");
    setNewContactRel("");
    setNewContactPhone("");
  }

  function handleAnswerCall() {
    if (!incomingCall) return;
    setCallAnswered(true);
    stopRingRef.current?.();
    if (LIVE_ENDPOINTS.voice && LIVE_ENDPOINTS.incidents && !incomingCall.audioUrl) {
      void speakRemoteBrief(
        () => api.voice.incident(incomingCall.incidentId),
        "An emergency assistance request was received. Confirm details with the reporter.",
        "en"
      );
    } else {
      speakBrief(incomingCall.triage.englishVoiceScript, "en", incomingCall.audioUrl);
    }
  }

  async function handleAcceptCall(inc: Incident) {
    stopSpeech();
    stopRingRef.current?.();
    await api.incidents.assign(inc.incidentId, { volunteerId: user.userId });
    setIncomingCall(null);
    setCallAnswered(false);
    await refreshData();
  }

  function handleDeclineCall() {
    stopSpeech();
    stopRingRef.current?.();
    setIncomingCall(null);
    setCallAnswered(false);
  }

  const mapsLink = (lat: number, lon: number) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;

  const staleWeather = LIVE_ENDPOINTS.zones && currentZone && !currentZone.isSimulated
    && Date.now() - Date.parse(currentZone.updatedAt) > 45 * 60 * 1000;
  const defaultBroadcast = currentZone
    ? `${currentZone.name}: ${currentZone.tempC}°C · Six-hour change ${currentZone.deltaT6h}°C · Visibility ${currentZone.visibilityM}m.`
    : "Connected to FrostPulse peer-rescue network near you.";

  return (
    <main className="relative mx-auto flex min-h-screen max-w-md flex-col gap-3 bg-[#060507] px-4 py-3 text-stone-100">
      {/* FORCEFUL TOP-HALF INCOMING CALL POP-UP (For nearby responders) */}
      {incomingCall && (
        <div className="fixed inset-x-0 top-0 z-50 mx-auto max-w-md border-b-2 border-red-500 bg-[#120708]/95 p-5 shadow-[0_24px_60px_rgba(239,68,68,0.45)] backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <span className="animate-pulse rounded-full border border-red-400/60 bg-red-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-red-200">
              {incomingCall.status === "ESCALATED_2KM"
                ? "URGENT NEARBY EMERGENCY CALL"
                : "NEARBY EMERGENCY AI CALL"}
            </span>
            <span className="font-mono text-[11px] font-bold text-amber-300">
              SEV {incomingCall.triage.severityScore}/10
            </span>
          </div>

          <h2 className="mt-2.5 text-xl font-bold text-white">{incomingCall.reporterName}</h2>
          <p className="font-mono text-[11px] text-amber-200">
            Near you in {incomingCall.zoneName} · {incomingCall.notes}
          </p>

          <div className="mt-3 rounded-xl border border-stone-800 bg-black/55 p-3 text-xs text-stone-200">
            <div className="mb-1 font-mono text-[10px] font-semibold text-amber-300">
              {callAnswered ? "SPEAKING AI TRIAGE BRIEF" : "TAP ANSWER TO HEAR DETAILS"}
            </div>
            <p>{incomingCall.triage.englishVoiceScript}</p>
            {callAnswered && (
              <ul className="mt-2 space-y-1 border-t border-stone-800 pt-2 font-mono text-[10px] text-stone-400">
                {incomingCall.triage.checklist.map((c, idx) => (
                  <li key={idx}>0{idx + 1}. {c}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-3.5 flex gap-2.5">
            <button
              onClick={handleDeclineCall}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 py-3 text-xs font-bold text-white"
            >
              <PhoneOff className="h-4 w-4" /> Decline
            </button>
            {!callAnswered ? (
              <button
                onClick={handleAnswerCall}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white"
              >
                <Phone className="h-4 w-4" /> Answer & Listen
              </button>
            ) : (
              <button
                onClick={() => handleAcceptCall(incomingCall)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-3 text-xs font-bold text-black"
              >
                <CheckCircle2 className="h-4 w-4" /> Accept & Help
              </button>
            )}
          </div>
        </div>
      )}

      {/* Multi-Tab Demo Switcher Bar */}
      {DEMO_AUTH && user.isJudgeDemo && <div className="flex items-center justify-between rounded-xl border border-amber-500/20 bg-[#110d0a] px-2.5 py-1.5 font-mono text-[10px]">
        <span className="text-amber-300">TAB PERSONA:</span>
        <div className="flex gap-1">
          <button
            onClick={() => switchJudgePersona("citizen")}
            className={`rounded px-2 py-0.5 ${
              user.name.includes("Ramesh") ? "bg-amber-500 font-bold text-black" : "text-stone-300"
            }`}
          >
            Ramesh
          </button>
          <button
            onClick={() => switchJudgePersona("volunteer")}
            className={`rounded px-2 py-0.5 ${
              user.name.includes("Aarav") ? "bg-amber-500 font-bold text-black" : "text-stone-300"
            }`}
          >
            Aarav
          </button>
          <button
            onClick={() => switchJudgePersona("admin")}
            className="rounded border border-stone-700 px-2 py-0.5 text-stone-300 hover:text-white"
          >
            Admin
          </button>
        </div>
      </div>}

      {/* Top Header: Unified User Identity + Sync Location + Weather + Settings */}
      <header className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-white">{user.name}</div>
            <div className="font-mono text-[10px] text-stone-400">
              {currentZone?.name || "Delhi"} ·{" "}
              <span className={user.available ? "text-emerald-400" : "text-stone-500"}>
                {user.available ? "Peer Rescue Active" : "Alerts Paused"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <SignOutButton />
            <button
              onClick={syncLocation}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-mono text-[10.5px] font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <LocateFixed className="h-3.5 w-3.5" /> Sync Location
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg border border-stone-700 p-1.5 text-stone-300 hover:border-amber-500/40 hover:text-white"
              title="Profile, Trusted Contacts & Medical Instructions"
            >
              <Settings className="h-4 w-4" />
            </button>
            {DEMO_AUTH && user.isJudgeDemo && <button
              onClick={() => router.push("/admin")}
              className="rounded-lg border border-stone-700 p-1.5 text-stone-300 hover:text-white"
              title="Command Center"
            >
              <Shield className="h-4 w-4" />
            </button>}
          </div>
        </div>

        {/* Weather + Coordinates + Reserved 1-2 Liner Broadcast Strip */}
        <div className="mt-2.5 flex items-center justify-between border-t border-stone-800/80 pt-2 font-mono text-[10px] text-stone-400">
          <span>
            {syncStatus} ({user.lat.toFixed(4)}, {user.lon.toFixed(4)})
          </span>
          {currentZone && (
            <span className={currentZone.riskLevel === "CRITICAL" ? "font-bold text-red-400" : "text-amber-300"}>
              {staleWeather && "Last reading · "}
              {currentZone.tempC}°C · {currentZone.deltaT6h}°C · Visibility {currentZone.visibilityM}m
            </span>
          )}
        </div>

        <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-black/45 px-3 py-2 text-[11px] leading-snug text-amber-100">
          <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="line-clamp-2">{liveBroadcast || weatherBroadcast || defaultBroadcast}</span>
        </div>
      </header>

      {checkinError && <p role="alert" className="text-sm text-rose-400">{checkinError}</p>}
      {/* Proactive Check-In Prompt */}
      {pendingCheckin && (
        <section className="rounded-2xl border border-amber-500/45 bg-amber-950/30 p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold text-amber-300">
              PROACTIVE COLD-SNAP CHECK-IN
            </span>
            <button
              onClick={() => {
                if (LIVE_ENDPOINTS.voice && LIVE_ENDPOINTS.checkins && !pendingCheckin.audioUrl) {
                  void speakRemoteBrief(
                    () => api.voice.checkin(pendingCheckin.checkinId),
                    pendingCheckin.englishScript,
                    "en"
                  );
                } else {
                  speakBrief(pendingCheckin.englishScript, "en", pendingCheckin.audioUrl);
                }
              }}
              className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-2 py-0.5 font-mono text-[10px] text-amber-200"
            >
              <Volume2 className="h-3 w-3" /> Listen
            </button>
          </div>
          <p className="mt-1.5 text-xs text-stone-200">{pendingCheckin.englishScript}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-semibold">
            <button
              onClick={() => handleCheckinRespond("OK")}
              className="rounded-xl border border-emerald-500/40 bg-emerald-600/20 py-2 text-emerald-200"
            >
              I&apos;m Safe
            </button>
            <button
              onClick={() => handleCheckinRespond("NEED_RUNNER")}
              className="rounded-xl border border-amber-500/50 bg-amber-600/25 py-2 text-amber-200"
            >
              Need Meds / Blanket
            </button>
          </div>
        </section>
      )}

      {/* Active Rescue Mission (if you accepted helping someone) */}
      {activeMission && (
        <section className="rounded-2xl border border-amber-400/50 bg-amber-950/25 p-4">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="font-bold text-amber-300">
              ACTIVE RESPONSE // {activeMission.incidentId.toUpperCase()}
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
                CAMP: {activeMission.targetShelterName} ({activeMission.campStatus})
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
                    note: `${user.name} is on the way`,
                  })
                  .then(refreshData)
              }
              className="rounded-xl border border-amber-500/40 bg-amber-500/20 py-2 text-amber-200"
            >
              On the Way
            </button>
            <button
              onClick={() =>
                api.incidents
                  .updateStatus(activeMission.incidentId, {
                    status: "RESOLVED",
                    actorId: user.userId,
                    note: "Assisted & stabilized",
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

      {/* SOS PANIC SECTION — Default is "Emergency"; optional symptom chips */}
      <div className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3">
        <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-stone-400">
          <span>OPTIONAL DETAIL (DEFAULT: GENERAL EMERGENCY)</span>
          {selectedSymptom && (
            <button
              onClick={() => setSelectedSymptom(null)}
              className="text-amber-300 underline"
            >
              Clear
            </button>
          )}
        </div>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {OPTIONAL_SYMPTOMS.map((s) => (
            <button
              key={s}
              onClick={() => setSelectedSymptom((prev) => (prev === s ? null : s))}
              className={`rounded-full px-2.5 py-1 font-mono text-[10px] ${
                selectedSymptom === s
                  ? "bg-red-600 text-white"
                  : "border border-stone-700 text-stone-300 hover:border-stone-500"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <input
          value={sosNotes}
          onChange={(e) => setSosNotes(e.target.value)}
          placeholder="Optional note (landmark, floor, injury)..."
          className="mb-2.5 w-full rounded-xl border border-stone-800 bg-black/40 px-3 py-2 text-xs text-stone-200 focus:border-red-500 focus:outline-none"
        />

        {countdown !== null ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-red-500 bg-red-950/50 py-6">
            <div className="font-mono text-2xl font-bold text-red-300">
              Sending Emergency SOS in {countdown}s...
            </div>
            <button
              onClick={() => setCountdown(null)}
              className="rounded-xl bg-stone-800 px-5 py-2 text-xs font-semibold text-white"
            >
              Cancel SOS
            </button>
          </div>
        ) : (
          <button
            onClick={() => setCountdown(3)}
            className="flex w-full flex-col items-center justify-center gap-1 rounded-2xl bg-red-600 py-6 text-white shadow-lg shadow-red-950/50 active:scale-95"
          >
            <AlertOctagon className="h-9 w-9" />
            <span className="text-lg font-extrabold">
              {selectedSymptom ? `SOS: ${selectedSymptom.toUpperCase()}` : "EMERGENCY SOS"}
            </span>
            <span className="text-[11px] text-red-100">Alerts people & responders near you</span>
          </button>
        )}
      </div>

      {/* LIVE CITIZEN SOS TRACKER */}
      {activeSos && (
        <section className="rounded-2xl border border-red-500/45 bg-red-950/25 p-3.5 text-xs">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="font-bold text-red-300">
              YOUR ACTIVE SOS // {activeSos.incidentId.toUpperCase()}
            </span>
            <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-200">
              {activeSos.status}
            </span>
          </div>
          {activeSos.assignedVolunteer ? (
            <div className="mt-2 flex items-center gap-2 text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                <strong>{activeSos.assignedVolunteer.name}</strong> is on the way (
                {activeSos.assignedVolunteer.etaMin ?? 2} min ETA)
              </span>
            </div>
          ) : (
            <div className="mt-1.5 text-stone-300">
              {activeSos.status === "ESCALATED_2KM"
                ? "Expanded alert sent to wider community responders near you."
                : "Ringing nearest responders near you right now..."}
            </div>
          )}
        </section>
      )}

      {/* LIVE USER NEIGHBORHOOD MAP */}
      <UserLiveMap
        lat={user.lat}
        lon={user.lon}
        shelters={shelters}
        incidents={unattendedAndRecent.filter((i) => i.status !== "RESOLVED")}
        onSelectIncident={(inc) => {
          setIncomingCall(inc);
          setCallAnswered(false);
        }}
      />

      {/* UNHOUSED PERSON IN NEED BUTTON */}
      <button
        onClick={() => setReportOpen(true)}
        className="flex items-center justify-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/15 py-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
      >
        <MapPin className="h-4 w-4" /> Unhoused Person in Need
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

      {/* ACTIVE UNATTENDED REQUESTS & RECENT CALLS NEAR YOU */}
      <section className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3.5">
        <h2 className="mb-2.5 font-mono text-[10.5px] font-semibold uppercase text-amber-300">
          Active Unattended Requests & Recent Calls Near You
        </h2>
        <div className="space-y-2">
          {unattendedAndRecent.length === 0 ? (
            <p className="text-xs text-stone-400">No active alerts near you right now.</p>
          ) : (
            unattendedAndRecent.map((inc) => {
              const unattended = !inc.assignedVolunteer && inc.status !== "RESOLVED";
              return (
                <div
                  key={inc.incidentId}
                  className="flex items-center justify-between rounded-xl border border-stone-800/80 bg-black/40 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">
                      [{inc.type}] {inc.reporterName}
                    </div>
                    <div className="font-mono text-[10px] text-stone-400">
                      {inc.zoneName} · {inc.status} · SEV {inc.triage.severityScore}/10
                    </div>
                  </div>
                  {unattended ? (
                    <button
                      onClick={() => {
                        setIncomingCall(inc);
                        setCallAnswered(false);
                      }}
                      className="rounded-lg bg-red-600 px-2.5 py-1.5 font-mono text-[10px] font-bold text-white"
                    >
                      Respond
                    </button>
                  ) : (
                    <span className="font-mono text-[10px] text-stone-400">
                      {inc.assignedVolunteer?.name || inc.status}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* NEAREST SHELTERS & 24x7 CLINICS */}
      <section className="rounded-2xl border border-stone-800 bg-[#100d0b] p-3.5">
        <h2 className="mb-2.5 font-mono text-[10.5px] font-semibold uppercase text-stone-400">
          Nearest Shelters & 24x7 Clinics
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

      {/* UNHOUSED PERSON IN NEED MODAL */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <form
            onSubmit={submitUnhousedReport}
            className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#120e0b] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Unhoused Person in Need</h2>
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
              Submit & Find Nearest Shelter
            </button>
          </form>
        </div>
      )}

      {/* SETTINGS MODAL: PROFILE, TRUSTED CONTACTS & MEDICAL INSTRUCTIONS */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={saveSettings}
            className="fp-scroll max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-amber-500/35 bg-[#120e0b] p-5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-stone-800 pb-3">
              <h2 className="text-base font-bold text-white">Safety Settings & Medical Profile</h2>
              <button type="button" onClick={() => setSettingsOpen(false)}>
                <X className="h-4 w-4 text-stone-400" />
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-stone-400">Full Name</span>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-black/50 px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-stone-400">Age</span>
                  <input
                    type="number"
                    value={editAge}
                    onChange={(e) => setEditAge(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-black/50 px-2.5 py-1.5"
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-stone-400">Phone Number</span>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+91..."
                  className="mt-1 w-full rounded-lg border border-stone-700 bg-black/50 px-2.5 py-1.5"
                />
              </label>

              <div>
                <span className="text-stone-400">Health Conditions</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {CONDITION_OPTIONS.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() =>
                        setEditConditions((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                        )
                      }
                      className={`rounded-full px-2.5 py-1 text-[10.5px] ${
                        editConditions.includes(c.id)
                          ? "bg-amber-500 font-semibold text-black"
                          : "border border-stone-700 text-stone-300"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="text-stone-400">
                  Important Medical Instructions (shared during SOS)
                </span>
                <textarea
                  rows={2}
                  value={editMedNotes}
                  onChange={(e) => setEditMedNotes(e.target.value)}
                  placeholder="Allergies, medications, pacemaker, spare key location..."
                  className="mt-1 w-full rounded-lg border border-stone-700 bg-black/50 px-2.5 py-1.5"
                />
              </label>

              <div className="rounded-xl border border-stone-800 bg-black/35 p-3">
                <div className="mb-2 font-mono text-[10.5px] font-semibold text-amber-300">
                  TRUSTED EMERGENCY CONTACTS ({editContacts.length})
                </div>
                <div className="space-y-1.5">
                  {editContacts.map((tc) => (
                    <div
                      key={tc.contactId}
                      className="flex items-center justify-between rounded-lg bg-stone-900/80 px-2.5 py-1.5"
                    >
                      <div>
                        <span className="font-semibold text-white">{tc.name}</span>{" "}
                        <span className="text-stone-400">({tc.relation})</span> ·{" "}
                        <span className="font-mono text-amber-200">{tc.phone}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setEditContacts((prev) =>
                            prev.filter((x) => x.contactId !== tc.contactId)
                          )
                        }
                        className="text-stone-400 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  <input
                    placeholder="Name"
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    className="rounded border border-stone-700 bg-black/50 px-2 py-1"
                  />
                  <input
                    placeholder="Relation"
                    value={newContactRel}
                    onChange={(e) => setNewContactRel(e.target.value)}
                    className="rounded border border-stone-700 bg-black/50 px-2 py-1"
                  />
                  <div className="flex gap-1">
                    <input
                      placeholder="Phone"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      className="w-full rounded border border-stone-700 bg-black/50 px-2 py-1"
                    />
                    <button
                      type="button"
                      onClick={addTrustedContact}
                      className="rounded bg-amber-500 px-2 text-black"
                      title="Add Contact"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-stone-800 bg-black/35 p-3">
                <span>Receive nearby peer emergency alerts</span>
                <input
                  type="checkbox"
                  checked={editAlertsOn}
                  onChange={(e) => setEditAlertsOn(e.target.checked)}
                  className="h-4 w-4"
                />
              </label>
            </div>

            {settingsSavedMsg && (
              <p className="mt-2 text-center font-semibold text-emerald-400">
                Profile & medical notes saved!
              </p>
            )}

            <button
              type="submit"
              className="mt-4 w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-black"
            >
              Save Safety Settings
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
