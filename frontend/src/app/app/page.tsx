"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Building2,
  CheckCircle2,
  Compass,
  ExternalLink,
  HeartPulse,
  IdCard,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  PhoneOff,
  Settings,
  Shield,
  UserRound,
} from "lucide-react";
import { api, DEMO_AUTH, LIVE_ENDPOINTS, loadStoredUser } from "@/lib/apiClient";
import { MemberSettingsModal } from "@/components/app/MemberSettingsModal";
import { SlideToSos } from "@/components/app/SlideToSos";
import { UnhousedReportModal } from "@/components/app/UnhousedReportModal";
import { haversineM, mockEscalateIncident, readDb } from "@/lib/mockStore";
import { advanceLiveRouteTracks, routeProgressLabel, syncLiveRouteTracks, type ActiveRouteTrack } from "@/lib/simRoutes";
import { makeMockJudgeUser } from "@/lib/mockData";
import { speakBrief, speakRemoteBrief, startRingtone, stopSpeech } from "@/lib/voicePlayer";
import { connectRealtime } from "@/lib/wsClient";
import type {
  CheckIn,
  BroadcastAlert,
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

type NavView = "LIVE" | "SHELTERS" | "ACTIVITY" | "PASS";

interface NotificationEntry {
  id: string;
  tag: string;
  text: string;
  time: string;
  tone: "info" | "warn" | "urgent";
}

const RAMESH_PATNA_LAT = 25.59293;
const RAMESH_PATNA_LON = 85.16727;

function isInsidePatna(lat: number, lon: number) {
  return lat >= 25.55 && lat <= 25.665 && lon >= 85.06 && lon <= 85.25;
}

export default function UnifiedMemberAppPage() {
  const [user, setUser] = useState<UserProfile>(() => {
    const stored = loadStoredUser();
    const base = stored && stored.role === "member" ? stored : makeMockJudgeUser("citizen");
    return base;
  });

  const [routes, setRoutes] = useState<ActiveRouteTrack[]>([]);
  const [checkin, setCheckin] = useState<CheckIn | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [zones, setZones] = useState<Zone[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [allIncidents, setAllIncidents] = useState<Incident[]>([]);
  const [weatherBroadcast, setWeatherBroadcast] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [syncingGps, setSyncingGps] = useState(false);

  const [navView, setNavView] = useState<NavView>("LIVE");
  const [mapFocus, setMapFocus] = useState<{ lat: number; lon: number } | null>(null);

  // SOS & Post-SOS Symptom Update State
  const [activeSosId, setActiveSosId] = useState<string | null>(null);
  const [sosSending, setSosSending] = useState(false);
  const [postSosDetailOpen, setPostSosDetailOpen] = useState(false);
  const [selectedSymptom, setSelectedSymptom] = useState<string | null>(null);
  const [sosNotes, setSosNotes] = useState("");
  const [updatingDetails, setUpdatingDetails] = useState(false);
  const [cancelSosConfirmOpen, setCancelSosConfirmOpen] = useState(false);
  const [endingSos, setEndingSos] = useState(false);
  const [backupDrawerOpen, setBackupDrawerOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  // Unhoused Report Modal
  const [reportOpen, setReportOpen] = useState(false);
  const [peopleCount, setPeopleCount] = useState(2);
  const [needsBlanket, setNeedsBlanket] = useState(true);
  const [needsMedical, setNeedsMedical] = useState(false);
  const [reportNotes, setReportNotes] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [recommendedShelter, setRecommendedShelter] = useState<Shelter | null>(null);

  // Settings Modal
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

  // Multi-Caller Incoming Emergency Carousel State
  const [incomingCalls, setIncomingCalls] = useState<Incident[]>([]);
  const [callIdx, setCallIdx] = useState(0);
  const [answeredCallIds, setAnsweredCallIds] = useState<Record<string, boolean>>({});
  const callCarouselRef = useRef<HTMLDivElement | null>(null);
  const callDragRef = useRef({ down: false, startX: 0, startScroll: 0, moved: false });
  const stopRingRef = useRef<(() => void) | null>(null);
  const seenCallIdsRef = useRef<Set<string>>(new Set());
  const dismissedIncidentIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => () => stopSpeech(), []);

  const pushNotification = useCallback(
    (tag: string, text: string, tone: NotificationEntry["tone"] = "info") => {
      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setNotifications((prev) => {
        if (prev[0]?.text === text) return prev;
        return [{ id: `${Date.now()}_${Math.random()}`, tag, text, time: nowLabel, tone }, ...prev].slice(0, 12);
      });
    },
    []
  );

  const enqueueIncomingCall = useCallback((inc: Incident) => {
    setIncomingCalls((prev) => {
      if (prev.some((c) => c.incidentId === inc.incidentId)) return prev;
      return [inc, ...prev];
    });
    setCallIdx(0);
    if (callCarouselRef.current) {
      callCarouselRef.current.scrollTo({ left: 0, behavior: "smooth" });
    }
  }, []);

  const refreshData = useCallback(async () => {
    const [z, s, activeInc, allInc, advisories, pendingCheckins] = await Promise.all([
      api.zones.list(),
      api.shelters.list(user.lat, user.lon),
      api.incidents.list("ACTIVE"),
      api.incidents.list("ALL"),
      LIVE_ENDPOINTS.zones || DEMO_AUTH ? api.broadcasts.list() : Promise.resolve([]),
      LIVE_ENDPOINTS.checkins || DEMO_AUTH ? api.checkins.list() : Promise.resolve([]),
    ]);
    setZones(z);
    setCheckin(pendingCheckins.find((item) => item.userId === user.userId && item.status === "PENDING") ?? null);
    if (DEMO_AUTH) {
      const personalIds = new Set(activeInc.filter((item) => item.reporterId === user.userId ||
        item.assignedVolunteer?.userId === user.userId).map((item) => item.incidentId));
      const world = readDb();
      setRoutes(world.activeRoutes.filter((route) => personalIds.has(route.incidentId)));
      const ownSos = activeInc.find((item) => item.type === "SOS" && item.reporterId === user.userId &&
        Date.parse(item.createdAt) >= world.simState.startedAt);
      setActiveSosId(ownSos?.incidentId ?? null);
    } else {
      const personalInc = activeInc.filter((item) => item.reporterId === user.userId ||
        item.assignedVolunteer?.userId === user.userId);
      setRoutes((prev) =>
        syncLiveRouteTracks(prev, personalInc, [{ userId: user.userId, lat: user.lat, lon: user.lon }], s)
      );
      const ownSos = activeInc.find((item) => item.type === "SOS" && item.reporterId === user.userId &&
        item.status !== "RESOLVED" && item.status !== "DECLINED");
      setActiveSosId(ownSos?.incidentId ?? null);
    }
    setShelters(s);
    setIncidents(activeInc);
    setAllIncidents(allInc);
    setWeatherBroadcast(advisories[0]?.message ?? null);
    // Prune calls that got assigned elsewhere or resolved
    setIncomingCalls((prev) =>
      prev.filter((c) => {
        const latest = activeInc.find((a) => a.incidentId === c.incidentId);
        return latest && !latest.assignedVolunteer && latest.status !== "RESOLVED" && latest.status !== "DECLINED";
      })
    );
  }, [user.lat, user.lon, user.userId]);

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
          const sameIdentity =
            inc?.reporterId === user.userId ||
            inc?.reporterName?.toLowerCase().startsWith(user.name.toLowerCase());
          if (
            inc?.incidentId &&
            inc.type !== "UNHOUSED" &&
            !sameIdentity &&
            (!DEMO_AUTH || haversineM(user.lat, user.lon, inc.lat, inc.lon) <=
              (msg.event === "VOICE_CALL_INCOMING" ? 500 : 2000)) &&
            !inc.assignedVolunteer &&
            !dismissedIncidentIdsRef.current.has(inc.incidentId) &&
            !seenCallIdsRef.current.has(`${inc.incidentId}_${msg.event}`)
          ) {
            seenCallIdsRef.current.add(`${inc.incidentId}_${msg.event}`);
            enqueueIncomingCall(inc);
          }
          if (msg.event === "ESCALATION_2KM" && inc?.incidentId && inc.type !== "UNHOUSED") {
            pushNotification(
              "2 km Escalation",
              `${inc.reporterName} in ${inc.zoneName} needs immediate help.`,
              "urgent"
            );
          }
        }
        if (DEMO_AUTH && msg.event === "TRUSTED_CONTACT_NOTIFIED") {
          const item = msg.payload as CheckIn;
          if (item.userId === user.userId) pushNotification("Check-In", "Demo trusted contact notified.", "warn");
        }
        if (DEMO_AUTH && msg.event === "INCIDENT_UPDATED") {
          const incident = msg.payload as Incident;
          if (incident.reporterId === user.userId && incident.type === "UNHOUSED" && incident.assignedVolunteer) {
            pushNotification("Ward Dispatch", `Help is coming · ${incident.assignedVolunteer.name} assigned.`, "info");
          }
        }
        if (msg.event === "ZONE_ALERT") {
          const z = msg.payload as Zone;
          if (z?.name) {
            pushNotification(
              "Cold Plunge",
              `${z.name} at ${z.tempC}°C (${z.deltaT6h}°C) · Vis ${z.visibilityM}m`,
              "warn"
            );
          }
        }
        if (msg.event === "CHECKIN_ALERT") {
          const chk = msg.payload as CheckIn;
          if (chk?.userId === user.userId) {
            pushNotification("Check-In", chk.englishScript, "warn");
            speakBrief(chk.englishScript, "en", chk.audioUrl);
          }
        }
        if (msg.event === "BROADCAST_ALERT") {
          const brd = msg.payload as BroadcastAlert;
          if (brd && (!brd.zoneId || brd.zoneId === user.zoneId)) {
            pushNotification(
              `${brd.senderTier} Alert`,
              brd.message,
              brd.severity === "CRITICAL" ? "urgent" : "warn"
            );
          }
        }
      },
      refreshData
    );
  }, [user.userId, user.name, user.available, user.lat, user.lon, user.zoneId, refreshData, pushNotification, enqueueIncomingCall]);

  useEffect(() => {
    if (DEMO_AUTH || !routes.some((route) => route.progress < 1)) return;
    const timer = window.setInterval(() => {
      setRoutes((prev) => advanceLiveRouteTracks(prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [routes]);

  // Ringtone plays if any queued incoming call has not been answered yet
  const hasUnansweredIncoming = incomingCalls.some((c) => !answeredCallIds[c.incidentId]);
  useEffect(() => {
    if (hasUnansweredIncoming) {
      stopRingRef.current = startRingtone();
    } else {
      stopRingRef.current?.();
      stopRingRef.current = null;
    }
    return () => {
      stopRingRef.current?.();
      stopRingRef.current = null;
    };
  }, [hasUnansweredIncoming]);

  // Step 1: Dispatch SOS immediately with zero pre-SOS friction -> Step 2: Open post-SOS symptom form
  async function dispatchEmergencySos() {
    if (sosSending) return;
    setSosSending(true);
    try {
      const res = await api.incidents.createSos({
        userId: user.userId,
        reporterName: user.name,
        lat: user.lat,
        lon: user.lon,
        lang: "en",
        symptomNotes: "Emergency",
        demoFastMode: true,
      });
      setActiveSosId(res.incident.incidentId);
      setSelectedSymptom(null);
      setSosNotes("");
      setPostSosDetailOpen(true);
      pushNotification("SOS Active", "Alerting nearby neighbors and ward command.", "urgent");
      speakBrief(
        "Help is being alerted near you. Please stay calm and remain in a safe spot.",
        "en"
      );
      await refreshData().catch(() => {
        pushNotification("SOS Active", "SOS sent. Unable to refresh responder updates yet.", "warn");
      });
    } catch (err) {
      pushNotification(
        "SOS Failed",
        err instanceof Error ? err.message : "Could not dispatch SOS right now. Try again.",
        "urgent"
      );
    } finally {
      setSosSending(false);
    }
  }

  async function submitPostSosSymptoms(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSos || updatingDetails) return;
    const summary = [selectedSymptom, sosNotes.trim()].filter(Boolean).join(" — ");
    if (!summary) {
      setPostSosDetailOpen(false);
      return;
    }
    setUpdatingDetails(true);
    try {
      const updated = await api.incidents.updateDetails(activeSos.incidentId, {
        symptomNotes: summary,
        actorId: user.userId,
      });
      if (!updated) throw new Error("The incident could not be updated.");
      setIncidents((previous) => previous.map((item) => item.incidentId === updated.incidentId ? updated : item));
      setPostSosDetailOpen(false);
      pushNotification("SOS Updated", "Your incident details were shared.", "info");
    } catch {
      pushNotification("SOS Update", "Could not share the details. Please try again.", "warn");
    } finally {
      setUpdatingDetails(false);
    }
  }

  async function confirmEndActiveSos() {
    if (!activeSos || endingSos) return;
    const toCloseIds = new Set<string>([activeSos.incidentId]);
    for (const inc of incidents) {
      if (inc.reporterId === user.userId && inc.status !== "RESOLVED" && inc.type !== "UNHOUSED") {
        toCloseIds.add(inc.incidentId);
      }
    }
    setEndingSos(true);
    try {
      for (const id of toCloseIds) {
        dismissedIncidentIdsRef.current.add(id);
        await api.incidents.updateStatus(id, {
          status: "RESOLVED",
          actorId: user.userId,
          note: "Ended & confirmed safe by reporter",
        });
      }
      stopSpeech();
      setIncidents((prev) => prev.filter((i) => !toCloseIds.has(i.incidentId)));
      setAllIncidents((prev) =>
        prev.map((i) => (toCloseIds.has(i.incidentId) ? { ...i, status: "RESOLVED" } : i))
      );
      setActiveSosId(null);
      setPostSosDetailOpen(false);
      setSelectedSymptom(null);
      setSosNotes("");
      setCancelSosConfirmOpen(false);
      pushNotification("SOS Ended", "Alert closed and marked safe.", "info");
      await refreshData();
    } catch (err) {
      pushNotification(
        "Unable to End",
        err instanceof Error ? err.message : "Could not close SOS right now.",
        "warn"
      );
    } finally {
      setEndingSos(false);
    }
  }

  const currentZone = useMemo(
    () => zones.find((z) => z.zoneId === user.zoneId) || zones[0],
    [zones, user.zoneId]
  );

  const activeSos = useMemo(
    () =>
      incidents.find(
        (i) =>
          i.type !== "UNHOUSED" &&
          !dismissedIncidentIdsRef.current.has(i.incidentId) &&
          ((activeSosId && i.incidentId === activeSosId) || i.reporterId === user.userId) &&
          i.status !== "RESOLVED" &&
          i.status !== "DECLINED"
      ) || null,
    [incidents, activeSosId, user.userId]
  );

  const activeMission = useMemo(
    () =>
      incidents.find(
        (i) =>
          i.type !== "UNHOUSED" &&
          i.assignedVolunteer?.userId === user.userId &&
          i.status !== "RESOLVED" &&
          i.status !== "DECLINED"
      ) || null,
    [incidents, user.userId]
  );

  const mapIncidents = useMemo(
    () =>
      allIncidents
        .filter(
          (i) =>
            i.type !== "UNHOUSED" &&
            i.reporterId !== user.userId &&
            i.status !== "RESOLVED" &&
            i.status !== "DECLINED"
        )
        .slice(0, 8),
    [allIncidents, user.userId]
  );

  const notificationHistory = useMemo<NotificationEntry[]>(() => {
    const base: NotificationEntry[] = [...notifications];
    if (weatherBroadcast && !base.some((n) => n.text === weatherBroadcast)) {
      base.push({
        id: "ward-broadcast",
        tag: "Advisory",
        text: weatherBroadcast,
        time: "Live",
        tone: "warn",
      });
    }
    if (currentZone) {
      base.push({
        id: "ward-telemetry",
        tag: currentZone.name,
        text: `${currentZone.name} · ${currentZone.tempC}°C (${currentZone.deltaT6h}°C) · Vis ${currentZone.visibilityM}m`,
        time: "Now",
        tone: currentZone.riskLevel === "CRITICAL" ? "urgent" : "info",
      });
    }
    if (!base.length) {
      base.push({
        id: "default-live",
        tag: "Status",
        text: "Connected to neighborhood network",
        time: "Live",
        tone: "info",
      });
    }
    return base;
  }, [notifications, weatherBroadcast, currentZone]);

  const latestNotif = notificationHistory[0];
  const missionRoute = routes.find((route) => route.incidentId === activeMission?.incidentId);
  const ownRoute = routes.find((route) => route.incidentId === activeSosId) ?? routes.find((route) => route.actorId !== user.userId);

  async function respondToCheckin(response: "OK" | "NEED_RUNNER") {
    if (!checkin) return;
    setCheckinBusy(true);
    try {
      await api.checkins.respond(checkin.checkinId, { response });
      pushNotification("Check-In", response === "OK" ? "Safety confirmed." : "Ward runner requested.", "info");
      await refreshData();
    } catch {
      pushNotification("Check-In", "Could not send your response. Try again.", "warn");
    } finally {
      setCheckinBusy(false);
    }
  }

  function syncLocation() {
    setMapFocus(null);
    if (user.isJudgeDemo) {
      setMapFocus({ lat: user.lat, lon: user.lon });
      pushNotification("Location", "Patna demo location active", "info");
      return;
    }
    if (!navigator.geolocation) {
      pushNotification("Location", "Location is unavailable on this device.", "warn");
      return;
    }
    setSyncingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        if (isInsidePatna(latitude, longitude)) {
          void applySyncedCoords(latitude, longitude, "Patna GPS location synced");
        } else {
          setSyncingGps(false);
          pushNotification("Location", "Your device is outside the Patna coverage area.", "warn");
        }
      },
      () => {
        setSyncingGps(false);
        pushNotification("Location", "Could not read your location. Check browser permissions.", "warn");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  async function applySyncedCoords(lat: number, lon: number, label: string) {
    try {
      try {
        const updated = await api.auth.toggleDuty({
          volunteerMode: true,
          available: user.available,
          lat,
          lon,
        });
        setUser(updated);
      } catch {
        setUser((prev) => ({ ...prev, lat, lon }));
      }
      pushNotification("GPS", label, "info");
      await refreshData();
    } finally {
      setSyncingGps(false);
    }
  }

  // Mouse-hold drag-to-swipe for Incoming Calls Carousel
  function handleCallPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = callCarouselRef.current;
    if (!el || incomingCalls.length <= 1) return;
    callDragRef.current = {
      down: true,
      startX: e.clientX,
      startScroll: el.scrollLeft,
      moved: false,
    };
  }

  function handleCallPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const st = callDragRef.current;
    const el = callCarouselRef.current;
    if (!st.down || !el) return;
    const dx = e.clientX - st.startX;
    if (Math.abs(dx) > 6) st.moved = true;
    if (st.moved) el.scrollLeft = st.startScroll - dx;
  }

  function handleCallPointerUp() {
    const st = callDragRef.current;
    const el = callCarouselRef.current;
    if (!st.down) return;
    st.down = false;
    if (el && st.moved && el.clientWidth > 0) {
      const idx = Math.round(el.scrollLeft / el.clientWidth);
      setCallIdx(idx);
      el.scrollTo({ left: idx * el.clientWidth, behavior: "smooth" });
    }
  }

  async function submitUnhousedReport(e: React.FormEvent) {
    e.preventDefault();
    try {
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
      pushNotification(
        "Outreach",
        `Matched ${res.nearestShelter.name} (${res.nearestShelter.bedsOpen} beds open)`,
        "info"
      );
      await refreshData();
    } catch (err) {
      pushNotification(
        "Outreach Error",
        err instanceof Error ? err.message : "Could not submit outreach report right now.",
        "warn"
      );
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const parsedAge = editAge.trim() ? Math.round(Number(editAge)) : undefined;
    try {
      const { user: updated } = await api.auth.updateProfile({
        name: editName.trim() || user.name,
        phone: editPhone.trim(),
        age: parsedAge !== undefined && Number.isFinite(parsedAge) && parsedAge >= 0 ? parsedAge : undefined,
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
    } catch (err) {
      pushNotification(
        "Profile Error",
        err instanceof Error ? err.message : "Could not save profile changes.",
        "warn"
      );
    }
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

  function handleAnswerCall(inc: Incident) {
    setAnsweredCallIds((prev) => ({ ...prev, [inc.incidentId]: true }));
    stopRingRef.current?.();
    if (LIVE_ENDPOINTS.voice && LIVE_ENDPOINTS.incidents && !inc.audioUrl) {
      void speakRemoteBrief(
        () => api.voice.incident(inc.incidentId),
        "An emergency assistance request was received. Confirm details with the reporter.",
        "en"
      );
    } else {
      speakBrief(inc.triage.englishVoiceScript, "en", inc.audioUrl);
    }
  }

  async function handleAcceptCall(inc: Incident) {
    stopSpeech();
    stopRingRef.current?.();
    try {
      await api.incidents.assign(inc.incidentId, { volunteerId: user.userId });
      setIncomingCalls((prev) => prev.filter((c) => c.incidentId !== inc.incidentId));
      setCallIdx(0);
      pushNotification("Mission", `En route to ${inc.reporterName}`, "info");
      await refreshData();
    } catch (err) {
      pushNotification(
        "Mission Taken",
        err instanceof Error ? err.message : "Another responder may have already accepted this call.",
        "warn"
      );
      await refreshData();
    }
  }

  function handleDeclineCall(inc: Incident) {
    dismissedIncidentIdsRef.current.add(inc.incidentId);
    stopSpeech();
    stopRingRef.current?.();
    setIncomingCalls((prev) => prev.filter((c) => c.incidentId !== inc.incidentId));
    setCallIdx(0);
    if (DEMO_AUTH) mockEscalateIncident(inc.incidentId, "Responder declined. Searching within 2 km.");
  }

  async function handleRequestSceneBackup(inc: Incident, reason: string) {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const updated = await api.incidents.requestBackup(inc.incidentId, `${user.name}: ${reason}`);
      setIncidents((prev) => prev.map((item) => (item.incidentId === updated.incidentId ? updated : item)));
      setBackupDrawerOpen(false);
      pushNotification("Backup Requested", `Ward & HQ alerted: ${reason}`, "warn");
      await refreshData();
    } catch (err) {
      pushNotification(
        "Backup Failed",
        err instanceof Error ? err.message : "Could not notify Ward/HQ right now.",
        "urgent"
      );
    } finally {
      setBackupBusy(false);
    }
  }

  // TEMP_DEV_BYPASS: Trigger incoming neighbor calls (cycling multiple callers to test multi-call carousel)
  async function simulateIncomingCall() {
    setNotifOpen(false);
    const activeSet = new Set(incomingCalls.map((c) => c.incidentId));
    const candidates = allIncidents.filter(
      (i) =>
        i.type !== "UNHOUSED" &&
        i.reporterId !== user.userId &&
        !i.reporterName.toLowerCase().startsWith(user.name.toLowerCase()) &&
        !i.assignedVolunteer &&
        i.status !== "RESOLVED" &&
        i.status !== "DECLINED" &&
        !activeSet.has(i.incidentId)
    );
    if (candidates.length > 0) {
      dismissedIncidentIdsRef.current.delete(candidates[0].incidentId);
      enqueueIncomingCall(candidates[0]);
      return;
    }
    const res = await api.incidents.createSos({
      userId: "usr_savitri",
      reporterName: "Savitri Devi (79)",
      lat: RAMESH_PATNA_LAT + 0.0017,
      lon: RAMESH_PATNA_LON + 0.0013,
      lang: "en",
      symptomNotes: "Severe Shivering — Ground floor near Metro Gate 2",
      demoFastMode: true,
    });
    dismissedIncidentIdsRef.current.delete(res.incident.incidentId);
    enqueueIncomingCall(res.incident);
    await refreshData();
  }

  const mapsLink = (lat: number, lon: number) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;

  const nearestShelter = recommendedShelter || shelters[0] || null;
  const openEmergencyCount = allIncidents.filter(
    (i) => i.type !== "UNHOUSED" && i.status !== "RESOLVED" && i.status !== "DECLINED"
  ).length;

  const visibilityBars = useMemo(() => {
    const base = currentZone ? Math.max(0.25, Math.min(1, currentZone.visibilityM / 800)) : 0.6;
    return [0.42, 0.65, 0.52, base, Math.min(1, base + 0.18), Math.max(0.22, base - 0.12), 0.72, 0.48];
  }, [currentZone]);

  const plungeRatio = currentZone
    ? Math.min(1, Math.max(0.15, Math.abs(currentZone.deltaT6h) / 14))
    : 0.4;

  return (
    <div className="flex min-h-[100svh] w-full items-center justify-center bg-[#02060e] sm:px-4 sm:py-3">
      {/* SMARTPHONE-PROPORTIONED BOUNDING BOX WITH FULL MOUSE & TOUCH SUPPORT */}
      <div className="relative h-[100svh] w-full overflow-hidden bg-[#0f2947] text-slate-100 sm:h-[min(844px,calc(100svh-1.5rem))] sm:aspect-[9/19.5] sm:w-auto sm:max-w-[390px] sm:rounded-[34px] sm:shadow-[0_28px_80px_rgba(2,8,18,0.85)]">
        {/* LIVE BLUEPRINT GEOSPATIAL CANVAS */}
        <div className="absolute inset-0 z-0">
          <UserLiveMap
            lat={user.lat}
            lon={user.lon}
            shelters={shelters}
            incidents={mapIncidents}
            demoRoutes={routes}
            focusPoint={mapFocus}
            fullBleed
            onSelectIncident={(inc) => {
              if (inc.type === "UNHOUSED") return;
              enqueueIncomingCall(inc);
            }}
          />
        </div>

        {(checkin || ownRoute) && (
          <aside className="absolute inset-x-3 top-24 z-[45] rounded-xl border border-sky-300/30 bg-slate-950/95 p-3 text-xs shadow-lg">
            {checkin && <>
              <p className="font-semibold text-sky-200">Cold-wave check-in</p>
              <p className="mt-1 text-white/85">{checkin.englishScript}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className="rounded bg-sky-800 px-2 py-1" onClick={() => {
                  if (LIVE_ENDPOINTS.voice) void speakRemoteBrief(() => api.voice.checkin(checkin.checkinId), checkin.englishScript, "en");
                  else speakBrief(checkin.englishScript, "en", checkin.audioUrl);
                }}>Listen</button>
                <button className="rounded bg-emerald-800 px-2 py-1" disabled={checkinBusy} onClick={() => respondToCheckin("OK")}>I&apos;m safe</button>
                <button className="rounded bg-amber-800 px-2 py-1" disabled={checkinBusy} onClick={() => respondToCheckin("NEED_RUNNER")}>Need meds or blanket</button>
              </div>
            </>}
            {ownRoute && <p className="mt-1 text-sky-200">{routeProgressLabel(ownRoute, !DEMO_AUTH)}</p>}
          </aside>
        )}
        {/* WHISPER-LIGHT MAP VIGNETTE */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-[4] transition-opacity duration-300 ${
            navView === "LIVE"
              ? "bg-[linear-gradient(180deg,rgba(3,8,18,0.32)_0%,rgba(3,8,18,0.04)_36%,rgba(3,8,18,0.06)_64%,rgba(3,8,18,0.34)_100%)]"
              : "bg-[#061224]/28 backdrop-blur-[4px]"
          }`}
        />

        {/* HUD LAYER */}
        <main className="pointer-events-none relative z-10 flex h-full w-full flex-col justify-between px-4 pt-4 pb-3.5">
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            {/* TOP 3 SQUIRCLE GLASS HEADER CONTROLS */}
            <header className="flex shrink-0 items-center justify-between">
              <button
                type="button"
                onClick={() => setNavView((v) => (v === "PASS" ? "LIVE" : "PASS"))}
                title={user.name || "Profile"}
                aria-label="Open profile"
                className={`pointer-events-auto flex h-11 w-11 items-center justify-center rounded-[15px] transition hover:bg-white/[0.12] active:scale-95 ${
                  navView === "PASS" ? "fp-glass-grad text-white" : "fp-glass text-white/90"
                }`}
              >
                <UserRound className="h-4 w-4" />
              </button>

              <div className="pointer-events-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={syncLocation}
                  title="Sync Location"
                  aria-label="Sync location"
                  className="fp-glass flex h-11 w-11 items-center justify-center rounded-[15px] text-white/85 transition hover:bg-white/[0.12] active:scale-95"
                >
                  <LocateFixed className={`h-4 w-4 ${syncingGps ? "animate-spin text-sky-300" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title="Safety Settings"
                  aria-label="Safety settings"
                  className="fp-glass flex h-11 w-11 items-center justify-center rounded-[15px] text-white/85 transition hover:bg-white/[0.12] active:scale-95"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* COMPACT NOTIFICATION PILL */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="fp-glass pointer-events-auto inline-flex max-w-[84%] items-center rounded-[14px] px-3.5 py-2 text-left text-[11.5px] font-light text-white/95 transition hover:bg-white/[0.12]"
              >
                <span className="truncate">{latestNotif.text}</span>
              </button>

              {notifOpen && (
                <div className="fp-glass-grad pointer-events-auto absolute top-full left-0 z-40 mt-2 w-[88%] rounded-[20px] px-3.5 py-2.5 text-xs">
                  <div className="mb-1 flex items-center justify-between py-1">
                    <span className="text-[11px] font-light text-white/65">Recent Updates</span>
                    <div className="flex items-center gap-2.5">
                      {process.env.NODE_ENV === "development" && (
                        <button
                          type="button"
                          onClick={simulateIncomingCall}
                          className="rounded-lg bg-red-500/25 px-2 py-0.5 text-[10.5px] font-medium text-red-200 hover:bg-red-500/40"
                        >
                          Sim Call
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-[11px] text-white/75 hover:text-white"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  <div className="fp-scroll max-h-40 divide-y divide-white/[0.08] overflow-y-auto">
                    {notificationHistory.map((item) => (
                      <div key={item.id} className="py-2">
                        <div className="flex items-center justify-between text-[10px]">
                          <span
                            className={
                              item.tone === "urgent"
                                ? "text-red-300"
                                : item.tone === "warn"
                                ? "text-amber-300"
                                : "text-sky-200"
                            }
                          >
                            {item.tag}
                          </span>
                          <span className="font-mono text-white/45">{item.time}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] font-light leading-snug text-white/90">
                          {item.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* SLIM INCOMING CALL CAROUSEL (Horizontal drag/swipe when multiple people are calling) */}
            {incomingCalls.length > 0 && (
              <div className="pointer-events-auto shrink-0">
                <div
                  ref={callCarouselRef}
                  onPointerDown={handleCallPointerDown}
                  onPointerMove={handleCallPointerMove}
                  onPointerUp={handleCallPointerUp}
                  onPointerCancel={handleCallPointerUp}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (!callDragRef.current.down && el.clientWidth > 0) {
                      setCallIdx(Math.round(el.scrollLeft / el.clientWidth));
                    }
                  }}
                  className={`fp-scroll flex snap-x snap-mandatory gap-2.5 overflow-x-auto scroll-smooth select-none ${
                    incomingCalls.length > 1 ? "cursor-grab active:cursor-grabbing" : ""
                  }`}
                >
                  {incomingCalls.map((call, idx) => {
                    const answered = Boolean(answeredCallIds[call.incidentId]);
                    return (
                      <section
                        key={call.incidentId}
                        className="fp-glass-emergency w-full shrink-0 snap-center rounded-[20px] px-3.5 py-3 text-white"
                      >
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="inline-flex items-center gap-1.5 text-red-200">
                            <span className="h-1.5 w-1.5 animate-ping rounded-full bg-red-300" />
                            {call.status === "ESCALATED_2KM" ? "2 km SOS" : "500m Call"}
                            {incomingCalls.length > 1 ? ` · ${idx + 1}/${incomingCalls.length}` : ""}
                          </span>
                          <span className="font-mono text-amber-200">
                            SEV {call.triage.severityScore}/10
                          </span>
                        </div>

                        <div className="mt-1 flex items-baseline justify-between gap-2">
                          <h2 className="truncate text-[15px] font-medium text-white">
                            {call.reporterName}
                          </h2>
                          <span className="shrink-0 text-[11px] font-light text-red-100/75">
                            {call.zoneName}
                          </span>
                        </div>

                        <p className="mt-0.5 line-clamp-1 text-[11px] font-light text-white/80">
                          {answered ? call.triage.englishVoiceScript : call.notes || "Emergency assistance requested"}
                        </p>

                        {answered && call.triage.checklist.length > 0 && (
                          <div className="mt-2 rounded-xl bg-black/25 px-2.5 py-2 text-[10.5px] font-light text-white/85">
                            {call.triage.checklist.slice(0, 2).map((c, cIdx) => (
                              <div key={cIdx} className="truncate">
                                <span className="mr-1 font-mono text-amber-300">0{cIdx + 1}.</span>
                                {c}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="mt-2.5 flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!callDragRef.current.moved) handleDeclineCall(call);
                            }}
                            className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-white/[0.12] text-[11px] text-white/90 hover:bg-white/[0.2]"
                          >
                            <PhoneOff className="h-3.5 w-3.5" /> Decline
                          </button>
                          {!answered ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (!callDragRef.current.moved) handleAnswerCall(call);
                              }}
                              className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-500/85 text-[11px] font-medium text-[#03140c] hover:bg-emerald-400"
                            >
                              <Phone className="h-3.5 w-3.5" /> Answer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (!callDragRef.current.moved) handleAcceptCall(call);
                              }}
                              className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-amber-400/90 text-[11px] font-medium text-[#170f02] hover:bg-amber-300"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Accept
                            </button>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>

                {incomingCalls.length > 1 && (
                  <div className="mt-1.5 flex items-center justify-center gap-1.5">
                    {incomingCalls.map((c, i) => (
                      <button
                        key={c.incidentId}
                        type="button"
                        aria-label={`Call ${i + 1}`}
                        onClick={() => {
                          callCarouselRef.current?.scrollTo({
                            left: i * (callCarouselRef.current.clientWidth || 0),
                            behavior: "smooth",
                          });
                          setCallIdx(i);
                        }}
                        className={`h-[3px] rounded-full transition-all ${
                          callIdx === i ? "w-5 bg-red-300" : "w-2 bg-white/30"
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ACTIVE ACCEPTED MISSION CARD */}
            {incomingCalls.length === 0 && activeMission && (
              <section className="fp-glass-warn pointer-events-auto shrink-0 rounded-[20px] p-3 text-xs">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-mono text-amber-200">{activeMission.incidentId}</span>
                  <span className="text-red-200">{activeMission.status}</span>
                </div>
                <div className="mt-0.5 font-normal text-white">
                  Helping {activeMission.reporterName} · {activeMission.zoneName}
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5 text-[11px]">
                  <a
                    href={mapsLink(activeMission.lat, activeMission.lon)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-xl bg-white/[0.12] text-white"
                  >
                    <Navigation className="h-3 w-3" /> Route
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      api.incidents
                        .updateStatus(activeMission.incidentId, {
                          status: "EN_ROUTE",
                          actorId: user.userId,
                          note: `${user.name} is on the way`,
                        })
                        .then(refreshData)
                    }
                    className="min-h-[32px] rounded-xl bg-amber-400/25 text-amber-100"
                  >
                    On Way
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy || activeMission.hqBackupRequested}
                    onClick={() => setBackupDrawerOpen((prev) => !prev)}
                    className={`min-h-[32px] rounded-xl font-medium ${
                      activeMission.hqBackupRequested
                        ? "bg-red-500/25 text-red-100 opacity-80"
                        : "bg-red-500/75 text-white hover:bg-red-400"
                    }`}
                  >
                    {activeMission.hqBackupRequested ? "Alerted" : "Backup"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      api.incidents
                        .updateStatus(activeMission.incidentId, {
                          status: "RESOLVED",
                          actorId: user.userId,
                          note: "Assisted & stabilized",
                        })
                        .then(() => {
                          setBackupDrawerOpen(false);
                          dismissedIncidentIdsRef.current.add(activeMission.incidentId);
                          return refreshData();
                        })
                    }
                    className="min-h-[32px] rounded-xl bg-emerald-500/85 font-medium text-[#03140c]"
                  >
                    Resolved
                  </button>
                </div>
                {backupDrawerOpen && !activeMission.hqBackupRequested && (
                  <div className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
                    <p className="text-[10.5px] text-amber-100/90">
                      Request urgent backup from Ward &amp; HQ:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        "Ambulance / severe case",
                        "Relief van / blankets",
                        "Need 2nd responder",
                      ].map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          disabled={backupBusy}
                          onClick={() => void handleRequestSceneBackup(activeMission, reason)}
                          className="rounded-lg bg-red-500/25 px-2.5 py-1 text-[10.5px] font-medium text-red-100 hover:bg-red-500/40"
                        >
                          {reason}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* ==================== TAB 1: LIVE MAP + TRANSPARENT TELEMETRY + 3 QUICK TOOLS + SOS ==================== */}
            {navView === "LIVE" && (
              <div className="flex min-h-0 flex-1 flex-col justify-between pt-0.5">
                {incomingCalls.length === 0 && (
                  <div className="flex items-start justify-between gap-3 rounded-2xl border border-sky-100/15 bg-[#071423]/90 px-3 py-2.5 shadow-lg backdrop-blur-md">
                    <div>
                      <div className="text-[11px] font-light text-white/75">
                        {currentZone?.name || "Patna"}{user.isJudgeDemo && " · Demo weather"}
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <span className="font-mono text-[42px] leading-none font-extralight tracking-[-0.04em] text-white tabular-nums">
                          {currentZone ? currentZone.tempC.toFixed(1) : "—"}
                        </span>
                        <span className="text-xs font-light text-white/75">°C</span>
                        {currentZone && (
                          <span className="fp-glass ml-1 rounded-full px-2 py-0.5 text-[10px] font-light text-sky-100">
                            {currentZone.riskLevel === "CRITICAL" ? "Critical" : currentZone.riskLevel === "WATCH" ? "Watch" : "Normal"}
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[10.5px] font-light text-white/65">6h drop</span>
                          <span className="font-mono text-xs text-white/95 tabular-nums">
                            {currentZone ? `${currentZone.deltaT6h}°C` : "—"}
                          </span>
                        </div>
                        <div className="mt-1 h-[2.5px] w-24 overflow-hidden rounded-full bg-white/20">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-sky-300 to-white"
                            style={{ width: `${Math.round(plungeRatio * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] font-light text-white/75">Visibility</div>
                      <div className="mt-0.5 font-mono text-2xl leading-none font-light text-white tabular-nums">
                        {currentZone?.visibilityM ?? "—"}
                        <span className="ml-0.5 text-[11px] text-white/70">m</span>
                      </div>

                      <div
                        aria-hidden="true"
                        className="mt-2.5 flex h-7 items-end justify-end gap-[4px]"
                      >
                        {visibilityBars.map((h, i) => (
                          <span
                            key={i}
                            className="w-[2.5px] rounded-full bg-sky-200/85"
                            style={{ height: `${Math.round(h * 100)}%` }}
                          />
                        ))}
                      </div>
                      <div className="mt-1 flex justify-end gap-3 font-mono text-[9px] text-white/55">
                        <span>-6h</span>
                        <span>Now</span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-1 items-end justify-end pb-1.5">
                  {mapFocus && (
                    <button
                      type="button"
                      onClick={() => setMapFocus(null)}
                      className="fp-glass pointer-events-auto rounded-full px-3 py-1 text-[11px] font-light text-white/90 hover:bg-white/[0.15]"
                    >
                      Recenter map
                    </button>
                  )}
                </div>

                {/* Bottom Section: Post-SOS Symptom Drawer (ONLY after SOS sent) OR 3 Quick Tool Tiles + SOS */}
                <div className="pointer-events-auto space-y-2.5 pb-1">
                  {/* POST-SOS SYMPTOM DRAWER — Opens ONLY after Emergency SOS is dispatched */}
                  {activeSos && postSosDetailOpen ? (
                    <form
                      onSubmit={submitPostSosSymptoms}
                      className="fp-glass-grad space-y-2 rounded-[20px] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-white">
                          SOS Sent · Add symptoms if able
                        </span>
                        <button
                          type="button"
                          onClick={() => setPostSosDetailOpen(false)}
                          className="text-[11px] text-white/60 hover:text-white"
                        >
                          Skip
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {OPTIONAL_SYMPTOMS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setSelectedSymptom((prev) => (prev === s ? null : s))}
                            className={`rounded-full px-2.5 py-1 text-[10.5px] transition ${
                              selectedSymptom === s
                                ? "bg-red-500/80 text-white"
                                : "bg-white/[0.08] text-white/75 hover:text-white"
                            }`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          value={sosNotes}
                          onChange={(e) => setSosNotes(e.target.value)}
                          placeholder="Floor, gate, spare key..."
                          className="fp-subcard min-w-0 flex-1 rounded-xl px-3 py-1.5 text-[11px] text-white placeholder:text-white/40 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={updatingDetails}
                          className="shrink-0 rounded-xl bg-white/[0.18] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.26]"
                        >
                          {updatingDetails ? "Saving" : "Update"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    /* QUICK TOOLS 3-SQUARE ROW (Calm obsidian top glass + grainy asymmetric sweeping color fold rising at bottom) */
                    <div className="grid grid-cols-3 gap-2">
                      {/* Square 1: Pin Unhoused Neighbor (Sculpted warm orange-amber sweep curling up from bottom-left like ref #3) */}
                      <button
                        type="button"
                        onClick={() => setReportOpen(true)}
                        className="fp-tile-glass fp-tile-amber group relative flex aspect-square flex-col justify-between overflow-hidden rounded-[20px] p-2.5 text-left active:scale-[0.98]"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 120 120"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute -inset-4 z-0 h-[calc(100%+32px)] w-[calc(100%+32px)] blur-[14px]"
                        >
                          <defs>
                            <linearGradient id="fp-fold-amber-outer" x1="0%" y1="100%" x2="88%" y2="25%">
                              <stop offset="0%" stopColor="#ea580c" stopOpacity="0.88" />
                              <stop offset="48%" stopColor="#f59e0b" stopOpacity="0.52" />
                              <stop offset="100%" stopColor="#0b0f19" stopOpacity="0" />
                            </linearGradient>
                            <radialGradient id="fp-fold-amber-core" cx="24%" cy="92%" r="66%">
                              <stop offset="0%" stopColor="#fde047" stopOpacity="0.88" />
                              <stop offset="42%" stopColor="#f97316" stopOpacity="0.48" />
                              <stop offset="100%" stopColor="#7c2d12" stopOpacity="0" />
                            </radialGradient>
                          </defs>
                          <path
                            d="M-15,52 C18,38 36,92 78,66 C98,54 114,82 132,72 L132,135 L-15,135 Z"
                            fill="url(#fp-fold-amber-outer)"
                          />
                          <path
                            d="M-10,82 C26,64 56,112 104,90 L104,135 L-10,135 Z"
                            fill="url(#fp-fold-amber-core)"
                          />
                        </svg>
                        <div className="relative z-10">
                          <div className="text-[11.5px] font-medium text-white">Pin Spot</div>
                          <p className="mt-0.5 text-[9.5px] font-light leading-tight text-white/75">
                            Unhoused in cold
                          </p>
                        </div>
                        <span className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/25 text-amber-100 backdrop-blur-sm transition group-hover:bg-amber-300/30">
                          <ArrowRight className="h-3 w-3" />
                        </span>
                        {/* Softly blended 3D Unhoused SVG tucked diagonally into bottom-right */}
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          style={{ filter: "saturate(0.75) drop-shadow(0 3px 6px rgba(0,0,0,0.35))" }}
                          className="pointer-events-none absolute -right-5 -bottom-5 z-0 h-[68px] w-[68px] opacity-45 transition-transform duration-300 group-hover:scale-105"
                        >
                          <polygon points="12,2.5 3.5,10.5 12,13" fill="#fde047" />
                          <polygon points="12,2.5 20.5,10.5 12,13" fill="#eab308" />
                          <polygon points="3.5,10.5 12,13 12,20.5 5,17" fill="#eab308" />
                          <polygon points="20.5,10.5 12,13 12,20.5 19,17" fill="#a16207" />
                          <circle cx="12" cy="9.2" r="1.9" fill="#1e1b18" />
                          <path d="M8.8 15.8c.3-2.1 1.6-3.2 3.2-3.2s2.9 1.1 3.2 3.2H8.8z" fill="#1e1b18" />
                        </svg>
                      </button>

                      {/* Square 2: Nearest Open Shelter (Curved emerald-teal ribbon fold sweeping up toward right like ref #2) */}
                      <button
                        type="button"
                        onClick={() => {
                          if (nearestShelter) {
                            setMapFocus({ lat: nearestShelter.lat, lon: nearestShelter.lon });
                          } else {
                            setNavView("SHELTERS");
                          }
                        }}
                        className="fp-tile-glass fp-tile-emerald group relative flex aspect-square flex-col justify-between overflow-hidden rounded-[20px] p-2.5 text-left active:scale-[0.98]"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 120 120"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute -inset-4 z-0 h-[calc(100%+32px)] w-[calc(100%+32px)] blur-[14px]"
                        >
                          <defs>
                            <linearGradient id="fp-fold-emerald-outer" x1="15%" y1="100%" x2="95%" y2="30%">
                              <stop offset="0%" stopColor="#047857" stopOpacity="0.78" />
                              <stop offset="52%" stopColor="#10b981" stopOpacity="0.58" />
                              <stop offset="100%" stopColor="#6ee7b7" stopOpacity="0.22" />
                            </linearGradient>
                            <radialGradient id="fp-fold-emerald-core" cx="82%" cy="88%" r="64%">
                              <stop offset="0%" stopColor="#a7f3d0" stopOpacity="0.82" />
                              <stop offset="45%" stopColor="#10b981" stopOpacity="0.46" />
                              <stop offset="100%" stopColor="#064e3b" stopOpacity="0" />
                            </radialGradient>
                          </defs>
                          <path
                            d="M-15,96 C26,90 52,58 84,64 C106,68 112,34 134,26 L134,135 L-15,135 Z"
                            fill="url(#fp-fold-emerald-outer)"
                          />
                          <path
                            d="M18,108 C58,92 84,54 134,62 L134,135 L18,135 Z"
                            fill="url(#fp-fold-emerald-core)"
                          />
                        </svg>
                        <div className="relative z-10">
                          <div className="text-[11.5px] font-medium text-white">Shelters</div>
                          <p className="mt-0.5 text-[9.5px] font-light leading-tight text-white/75">
                            {nearestShelter
                              ? `${nearestShelter.bedsOpen} beds · ${nearestShelter.distanceM ?? "--"}m`
                              : "Locate open beds"}
                          </p>
                        </div>
                        <span className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/25 text-emerald-100 backdrop-blur-sm transition group-hover:bg-emerald-300/30">
                          <ArrowRight className="h-3 w-3" />
                        </span>
                        {/* Softly blended 3D Shelter SVG tucked diagonally into bottom-right */}
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          style={{ filter: "saturate(0.75) drop-shadow(0 3px 6px rgba(0,0,0,0.35))" }}
                          className="pointer-events-none absolute -right-5 -bottom-5 z-0 h-[68px] w-[68px] opacity-45 transition-transform duration-300 group-hover:scale-105"
                        >
                          <polygon points="12,2.5 2.5,10 12,13.5" fill="#6ee7b7" />
                          <polygon points="12,2.5 21.5,10 12,13.5" fill="#10b981" />
                          <polygon points="4,10.5 12,13.5 12,20.5 4,17" fill="#059669" />
                          <polygon points="20,10.5 12,13.5 12,20.5 20,17" fill="#065f46" />
                          <polygon points="14.2,14.8 17.8,13.4 17.8,18.2 14.2,19.4" fill="#fef08a" />
                        </svg>
                      </button>

                      {/* Square 3: Nearby SOS Activity (Luminous bottom-right cyan-ice flare melting into soft cobalt on bottom-left like ref #1) */}
                      <button
                        type="button"
                        onClick={() => setNavView("ACTIVITY")}
                        className="fp-tile-glass fp-tile-sky group relative flex aspect-square flex-col justify-between overflow-hidden rounded-[20px] p-2.5 text-left active:scale-[0.98]"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 120 120"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute -inset-4 z-0 h-[calc(100%+32px)] w-[calc(100%+32px)] blur-[14px]"
                        >
                          <defs>
                            <radialGradient id="fp-fold-sky-left" cx="18%" cy="90%" r="58%">
                              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.62" />
                              <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
                            </radialGradient>
                            <radialGradient id="fp-fold-sky-right" cx="84%" cy="88%" r="70%">
                              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.92" />
                              <stop offset="30%" stopColor="#38bdf8" stopOpacity="0.72" />
                              <stop offset="62%" stopColor="#2563eb" stopOpacity="0.32" />
                              <stop offset="100%" stopColor="#091328" stopOpacity="0" />
                            </radialGradient>
                          </defs>
                          <path
                            d="M-15,74 C24,96 72,72 132,34 L132,135 L-15,135 Z"
                            fill="url(#fp-fold-sky-right)"
                          />
                          <circle
                            cx="18"
                            cy="108"
                            r="56"
                            fill="url(#fp-fold-sky-left)"
                          />
                        </svg>
                        <div className="relative z-10">
                          <div className="text-[11.5px] font-medium text-white">Live Feed</div>
                          <p className="mt-0.5 text-[9.5px] font-light leading-tight text-white/75">
                            {openEmergencyCount} active SOS nearby
                          </p>
                        </div>
                        <span className="relative z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/25 text-sky-100 backdrop-blur-sm transition group-hover:bg-sky-300/30">
                          <ArrowRight className="h-3 w-3" />
                        </span>
                        {/* Softly blended 3D SOS Gem SVG tucked diagonally into bottom-right */}
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          style={{ filter: "saturate(0.75) drop-shadow(0 3px 8px rgba(153,27,27,0.4))" }}
                          className="pointer-events-none absolute -right-5 -bottom-5 z-0 h-[68px] w-[68px] opacity-45 transition-transform duration-300 group-hover:scale-105"
                        >
                          <circle cx="12" cy="12" r="9.5" fill="rgba(239,68,68,0.28)" />
                          <polygon points="12,3 5,11 12,13.5" fill="#fecaca" />
                          <polygon points="12,3 19,11 12,13.5" fill="#ef4444" />
                          <polygon points="5,11 12,13.5 12,21" fill="#ef4444" />
                          <polygon points="19,11 12,13.5 12,21" fill="#991b1b" />
                          <circle cx="12" cy="11.5" r="2" fill="#ffffff" opacity="0.92" />
                        </svg>
                      </button>
                    </div>
                  )}

                  {/* Active Live SOS Status Card OR Heavy iPhone Slide-to-SOS */}
                  {activeSos ? (
                    <div className="fp-glass-emergency rounded-[22px] px-4 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="font-mono text-red-100">{activeSos.incidentId}</span>
                            <span className="text-white/85">{activeSos.status}</span>
                          </div>
                          {activeSos.assignedVolunteer ? (
                            <div className="mt-1 flex items-center gap-1.5 text-xs text-emerald-200">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">
                                {activeSos.assignedVolunteer.name} en route
                                {activeSos.assignedVolunteer.etaMin != null && (
                                  <> · {activeSos.assignedVolunteer.etaMin} min estimated</>
                                )}
                              </span>
                            </div>
                          ) : (
                            <p className="mt-0.5 truncate text-[11px] font-light text-red-100/85">
                              {activeSos.notes && activeSos.notes !== "Emergency"
                                ? activeSos.notes
                                : activeSos.status === "ESCALATED_2KM"
                                ? "Expanded to 2 km net."
                                : "Ringing 500m responders..."}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPostSosDetailOpen((v) => !v)}
                            className="rounded-xl bg-white/[0.12] px-2.5 py-1.5 text-[11px] text-white/90 hover:bg-white/[0.2]"
                          >
                            {postSosDetailOpen ? "Hide" : "Symptoms"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelSosConfirmOpen(true)}
                            className="rounded-xl bg-white/[0.2] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.3]"
                          >
                            End SOS
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <SlideToSos
                      label="Slide for emergency SOS"
                      disabled={sosSending}
                      activeSosStatus={activeSos ? (activeSos as Incident).status : null}
                      onTrigger={dispatchEmergencySos}
                    />
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 2: PASS ==================== */}
            {navView === "PASS" && (
              <div className="fp-scroll pointer-events-auto min-h-0 flex-1 space-y-3.5 overflow-y-auto pt-1 pb-2">
                <div className="text-center drop-shadow-[0_2px_10px_rgba(2,8,18,0.8)]">
                  <div className="text-[11px] font-light text-white/65">Response Radius</div>
                  <div className="mt-0.5 flex items-baseline justify-center gap-1">
                    <span className="font-mono text-3xl font-medium tracking-tight text-white">
                      500
                    </span>
                    <span className="text-sm font-light text-white/55">m · 2 km net</span>
                  </div>
                </div>

                <div>
                  <div
                    onClick={() => setSettingsOpen(true)}
                    className="fp-glass-grad flex cursor-pointer items-center justify-between rounded-t-[22px] px-4 pt-3 pb-7"
                  >
                    <span className="text-xs font-normal text-white/95">Safety ID &rsaquo;</span>
                    <span className="font-mono text-[11px] tracking-widest text-white/80">
                      •••• {user.userId.slice(-4).toUpperCase()}
                    </span>
                    <span className="rounded-md bg-white/[0.12] px-2 py-0.5 font-mono text-[10px] text-sky-100">
                      {currentZone?.wardCode || "DEL"}
                    </span>
                  </div>

                  <div className="fp-glass -mt-4 grid grid-cols-4 gap-2 rounded-[22px] px-3 py-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => setNavView("LIVE")}
                      className="flex flex-col items-center gap-1.5 text-[11px] text-white/90"
                    >
                      <span className="flex h-11 w-11 items-center justify-center rounded-[15px] bg-red-500/75 text-white shadow-[0_8px_20px_rgba(239,68,68,0.35)]">
                        <AlertOctagon className="h-4 w-4" />
                      </span>
                      <span className="font-light">SOS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      className="flex flex-col items-center gap-1.5 text-[11px] text-white/85"
                    >
                      <span className="fp-subcard flex h-11 w-11 items-center justify-center rounded-[15px] text-white hover:bg-white/[0.12]">
                        <MapPin className="h-4 w-4" />
                      </span>
                      <span className="font-light">Pin Spot</span>
                    </button>
                    <button
                      type="button"
                      onClick={syncLocation}
                      className="flex flex-col items-center gap-1.5 text-[11px] text-white/85"
                    >
                      <span className="fp-subcard flex h-11 w-11 items-center justify-center rounded-[15px] text-white hover:bg-white/[0.12]">
                        <LocateFixed className="h-4 w-4" />
                      </span>
                      <span className="font-light">Sync GPS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="flex flex-col items-center gap-1.5 text-[11px] text-white/85"
                    >
                      <span className="fp-subcard flex h-11 w-11 items-center justify-center rounded-[15px] text-white hover:bg-white/[0.12]">
                        <HeartPulse className="h-4 w-4" />
                      </span>
                      <span className="font-light">Profile</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="fp-glass-grad flex w-full items-center gap-3 rounded-[20px] p-3.5 text-left transition hover:opacity-95"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-white/[0.12] text-sky-200">
                    <Shield className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white">
                      {user.trustedContacts?.length ?? 0} Trusted Contacts ·{" "}
                      {user.conditions?.length ?? 0} Conditions
                    </div>
                    <div className="truncate text-[11px] font-light text-white/65">
                      {user.medicalInstructions || "Tap to add emergency medical notes"}
                    </div>
                  </div>
                </button>

                <div className="fp-glass rounded-[22px] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-white">Recent Alerts</span>
                    <button
                      type="button"
                      onClick={() => setNavView("ACTIVITY")}
                      className="text-[11px] text-sky-200 hover:text-white"
                    >
                      See all
                    </button>
                  </div>
                  <div className="divide-y divide-white/[0.08]">
                    {allIncidents
                      .filter((i) => i.type !== "UNHOUSED" || i.reporterId === user.userId)
                      .slice(0, 4)
                      .map((inc) => (
                        <div key={inc.incidentId} className="flex items-center justify-between py-2.5 text-xs">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[11px] text-[10.5px] font-medium ${
                                inc.type === "UNHOUSED"
                                  ? "bg-amber-400/20 text-amber-200"
                                  : "bg-red-500/25 text-red-200"
                              }`}
                            >
                              {inc.type === "UNHOUSED" ? "P" : "SOS"}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-white">{inc.reporterName}</div>
                              <div className="truncate text-[10.5px] font-light text-white/55">
                                {inc.zoneName}
                              </div>
                            </div>
                          </div>
                          <div className="ml-2 shrink-0 text-right">
                            <div className="font-mono text-[11px] text-white/90">
                              SEV {inc.triage.severityScore}/10
                            </div>
                            <div
                              className={`text-[10px] ${
                                inc.status === "RESOLVED" ? "text-emerald-300" : "text-white/55"
                              }`}
                            >
                              {inc.status === "RESOLVED" ? "Cleared" : inc.status}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 3: SHELTERS ==================== */}
            {navView === "SHELTERS" && (
              <div className="fp-scroll pointer-events-auto min-h-0 flex-1 overflow-y-auto pt-1 pb-2">
                <div className="fp-glass-grad rounded-[22px] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-white">Night Shelters & Clinics</span>
                    <span className="font-mono text-[11px] text-white/60">{shelters.length} nearby</span>
                  </div>
                  <div className="divide-y divide-white/[0.08]">
                    {shelters.slice(0, 8).map((s) => (
                      <div
                        key={s.shelterId}
                        onClick={() => {
                          setMapFocus({ lat: s.lat, lon: s.lon });
                          setNavView("LIVE");
                        }}
                        className="flex cursor-pointer items-center justify-between py-3 text-xs transition hover:bg-white/[0.04]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[11px] text-[11px] font-semibold ${
                              s.type === "CLINIC"
                                ? "bg-rose-500/25 text-rose-100"
                                : "bg-emerald-400/20 text-emerald-100"
                            }`}
                          >
                            {s.type === "CLINIC" ? "H+" : "S"}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-white">{s.name}</div>
                            <div className="truncate text-[10.5px] font-light text-white/60">
                              {s.blanketsOpen} blankets · {currentZone?.fogWarning ? "Low-vis route" : "Clear road"}
                            </div>
                          </div>
                        </div>
                        <div className="ml-2 flex shrink-0 items-center gap-2.5">
                          <div className="text-right">
                            <div className="font-mono text-[11px] text-emerald-300">
                              {s.bedsOpen} beds
                            </div>
                            <div className="font-mono text-[10px] text-white/55">
                              {s.distanceM ?? "--"}m
                            </div>
                          </div>
                          <a
                            href={mapsLink(s.lat, s.lon)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-white/[0.1] text-white/85 hover:bg-white/20"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== TAB 4: ACTIVITY ==================== */}
            {navView === "ACTIVITY" && (
              <div className="fp-scroll pointer-events-auto min-h-0 flex-1 overflow-y-auto pt-1 pb-2">
                <div className="fp-glass-grad rounded-[22px] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-white">Local Activity & Calls</span>
                    <span className="font-mono text-[11px] text-white/60">
                      {allIncidents.length} total
                    </span>
                  </div>
                  <div className="divide-y divide-white/[0.08]">
                    {allIncidents
                      .filter((i) => i.type !== "UNHOUSED" || i.reporterId === user.userId)
                      .slice(0, 10)
                      .map((inc) => {
                        const canRespond =
                          inc.type !== "UNHOUSED" &&
                          inc.reporterId !== user.userId &&
                          !inc.assignedVolunteer &&
                          inc.status !== "RESOLVED" &&
                          inc.status !== "DECLINED";
                        return (
                          <div
                            key={inc.incidentId}
                            className="flex items-center justify-between py-3 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[11px] text-[10.5px] font-semibold ${
                                  inc.type === "UNHOUSED"
                                    ? "bg-amber-400/20 text-amber-100"
                                    : "bg-red-500/25 text-red-100"
                                }`}
                              >
                                {inc.type === "UNHOUSED" ? "PIN" : "SOS"}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-white">{inc.reporterName}</div>
                                <div className="truncate text-[10.5px] font-light text-white/60">
                                  {inc.zoneName} · {inc.notes || inc.triage.dispatchType}
                                </div>
                              </div>
                            </div>

                            <div className="ml-2 shrink-0 text-right">
                              {canRespond ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    enqueueIncomingCall(inc);
                                    setNavView("LIVE");
                                  }}
                                  className="rounded-xl bg-red-500/80 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-red-500"
                                >
                                  Respond
                                </button>
                              ) : (
                                <>
                                  <div className="font-mono text-[11px] text-white/85">
                                    SEV {inc.triage.severityScore}/10
                                  </div>
                                  <div
                                    className={`text-[10px] ${
                                      inc.status === "RESOLVED"
                                        ? "text-emerald-300"
                                        : "text-white/55"
                                    }`}
                                  >
                                    {inc.status === "RESOLVED" ? "Cleared" : inc.status}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* BOTTOM 4 SQUIRCLE GLASS BUTTONS IDENTICAL TO TOP HEADER BUTTONS */}
          <nav
            aria-label="Member app navigation"
            className="pointer-events-auto mt-2 grid shrink-0 grid-cols-4 gap-1 rounded-2xl border border-sky-100/15 bg-[#071423]/95 p-1"
          >
            {(
              [
                { id: "LIVE", label: "Live Map", Icon: Compass },
                { id: "SHELTERS", label: "Shelters", Icon: Building2 },
                { id: "ACTIVITY", label: "Activity", Icon: Activity },
                { id: "PASS", label: "Safety Pass", Icon: IdCard },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = navView === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  onClick={() => setNavView(id)}
                  className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-[10px] font-medium leading-tight transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-200 ${
                    active
                      ? "bg-sky-300/20 text-white"
                      : "text-slate-200 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </main>

        {/* END SOS CONFIRMATION MODAL INSIDE MOBILE BOUNDING BOX */}
        {cancelSosConfirmOpen && activeSos && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center bg-[#030a17]/65 p-5 backdrop-blur-md"
            onClick={() => setCancelSosConfirmOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="fp-glass-grad w-full rounded-[24px] p-5 text-slate-100"
            >
              <h2 className="text-[15px] font-medium text-white">End Emergency SOS?</h2>
              <p className="mt-1.5 text-xs font-light leading-relaxed text-white/75">
                Nearby neighbors and ward responders will stop receiving active dispatch updates for{" "}
                <span className="font-mono text-white">{activeSos.incidentId}</span>. Only end
                this alert if you are safe.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setCancelSosConfirmOpen(false)}
                  className="min-h-[42px] flex-1 rounded-xl bg-white/[0.14] text-xs font-medium text-white hover:bg-white/[0.22]"
                >
                  Keep Active
                </button>
                <button
                  type="button"
                  disabled={endingSos}
                  onClick={confirmEndActiveSos}
                  className="min-h-[42px] flex-1 rounded-xl bg-red-500/85 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {endingSos ? "Ending..." : "Yes, I'm Safe"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CONTAINED MODALS */}
        <UnhousedReportModal
          open={reportOpen}
          peopleCount={peopleCount}
          setPeopleCount={setPeopleCount}
          needsBlanket={needsBlanket}
          setNeedsBlanket={setNeedsBlanket}
          needsMedical={needsMedical}
          setNeedsMedical={setNeedsMedical}
          reportNotes={reportNotes}
          setReportNotes={setReportNotes}
          photoPreview={photoPreview}
          setPhotoPreview={setPhotoPreview}
          onClose={() => setReportOpen(false)}
          onSubmit={submitUnhousedReport}
        />

        <MemberSettingsModal
          open={settingsOpen}
          editName={editName}
          setEditName={setEditName}
          editAge={editAge}
          setEditAge={setEditAge}
          editPhone={editPhone}
          setEditPhone={setEditPhone}
          editConditions={editConditions}
          setEditConditions={setEditConditions}
          editMedNotes={editMedNotes}
          setEditMedNotes={setEditMedNotes}
          editContacts={editContacts}
          setEditContacts={setEditContacts}
          newContactName={newContactName}
          setNewContactName={setNewContactName}
          newContactRel={newContactRel}
          setNewContactRel={setNewContactRel}
          newContactPhone={newContactPhone}
          setNewContactPhone={setNewContactPhone}
          editAlertsOn={editAlertsOn}
          setEditAlertsOn={setEditAlertsOn}
          settingsSavedMsg={settingsSavedMsg}
          onAddContact={addTrustedContact}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
        />
      </div>
    </div>
  );
}
