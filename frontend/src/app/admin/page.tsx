"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PatnaTacticalMap, { type MapActions } from "@/components/PatnaTacticalMap";
import LiveThermalThread from "@/components/LiveThermalThread";
import ServicesLogModal from "@/components/ServicesLogModal";
import ShelterCapacityModal from "@/components/ShelterCapacityModal";
import ThermalDropTree from "@/components/ThermalDropTree";
import { api, DEMO_AUTH, LIVE_ENDPOINTS, loadStoredUser } from "@/lib/apiClient";
import {
  lowPolyClinicSvg,
  lowPolyShelterSvg,
  lowPolySosGemSvg,
  lowPolyUnhousedSvg,
  lowPolyVanSvg,
  lowPolyVolunteerSvg,
} from "@/lib/lowPolyMarkers";
import SignOutButton from "@/components/SignOutButton";
import { speakBrief, speakRemoteBrief } from "@/lib/voicePlayer";
import type { WeatherGridPoint } from "@/lib/weatherApi";
import { mockResetDb, readDb } from "@/lib/mockStore";
import {
  advanceLiveRouteTracks,
  routePosition,
  routeProgressLabel,
  syncLiveRouteTracks,
  type ActiveRouteTrack,
} from "@/lib/simRoutes";
import { connectRealtime } from "@/lib/wsClient";
import {
  isInJurisdiction,
  type AdminTier,
  type BroadcastAlert,
  type CampStatus,
  type CheckIn,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type NearestVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

const COMMAND_DATA_READY = !LIVE_ENDPOINTS.auth ||
  (LIVE_ENDPOINTS.zones && LIVE_ENDPOINTS.incidents);

function isOpenIncident(incident: Incident) {
  return incident.status !== "RESOLVED" && incident.status !== "DECLINED";
}

const nextCampStatus: Partial<Record<CampStatus, CampStatus>> = {
  NOTIFIED: "PREPARING",
  PREPARING: "HANDED_OVER",
  HANDED_OVER: "ARRIVED",
};

type NavSection = "LIVE" | "TREE" | "SERVICES" | "CHECKINS";

export default function AdminCommandCenterPage() {
  const mapActionsRef = useRef<MapActions | null>(null);

  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);
  const [demoRoutes, setDemoRoutes] = useState<ActiveRouteTrack[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [weatherGrid, setWeatherGrid] = useState<WeatherGridPoint[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [volunteers, setVolunteers] = useState<MapVolunteer[]>([]);
  const [members, setMembers] = useState<MapMemberPin[]>([]);
  const [allIncidents, setAllIncidents] = useState<Incident[]>([]);
  const [checkins, setCheckins] = useState<CheckIn[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastAlert[]>([]);

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [expandedWarningId, setExpandedWarningId] = useState<string | null>(null);
  const [nearestVols, setNearestVols] = useState<NearestVolunteer[]>([]);
  const [nearestShelters, setNearestShelters] = useState<Shelter[]>([]);
  const [focusCoords, setFocusCoords] = useState<{ lat: number; lon: number; zoom: number } | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>("LIVE");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showTreeModal, setShowTreeModal] = useState<boolean>(false);
  const [showServicesModal, setShowServicesModal] = useState<boolean>(false);
  const [showSheltersModal, setShowSheltersModal] = useState<boolean>(false);
  const [showCheckinsModal, setShowCheckinsModal] = useState<boolean>(false);
  const [showSimModal, setShowSimModal] = useState<boolean>(false);
  const [expandedAlertTab, setExpandedAlertTab] = useState<"INCIDENTS" | "ADVISORIES">("INCIDENTS");

  const [simZoneId, setSimZoneId] = useState<string>("zone_kankarbagh");
  const [advMessage, setAdvMessage] = useState<string>("");
  const [advSeverity, setAdvSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">("WARNING");
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [seqState, setSeqState] = useState<{ running: boolean; step: number; total: number; label: string }>({
    running: false,
    step: 0,
    total: 4,
    label: "",
  });
  const seqTimersRef = useRef<number[]>([]);

  const [loadError, setLoadError] = useState(false);
  const [matchError, setMatchError] = useState(false);
  const [matchRetry, setMatchRetry] = useState(0);
  const refreshInFlight = useRef<Promise<void> | null>(null);
  const campDesk = adminUser?.adminTier === "CAMP";

  const refreshAll = useCallback(() => {
    if (!adminUser || !COMMAND_DATA_READY) return;
    if (refreshInFlight.current) return refreshInFlight.current;
    const pending = (async () => {
      try {
        const [gridRes, sList, vList, mList, incAll, chkList, brList] = await Promise.all([
          api.zones.liveGrid(),
          api.shelters.list(),
          campDesk ? [] : api.volunteers.list(),
          campDesk ? [] : api.members.list(),
          api.incidents.list("ALL"),
          campDesk ? [] : api.checkins.list(),
          api.broadcasts.list(),
        ]);
        if (DEMO_AUTH) {
          const ids = new Set(incAll.filter((incident) => isInJurisdiction({
            zoneId: incident.zoneId, targetShelterId: incident.targetShelterId ?? undefined,
          }, adminUser)).map((item) => item.incidentId));
          setDemoRoutes(readDb().activeRoutes.filter((route) => ids.has(route.incidentId)));
        } else {
          const scopedInc = incAll.filter((incident) => isInJurisdiction({
            zoneId: incident.zoneId, targetShelterId: incident.targetShelterId ?? undefined,
          }, adminUser));
          setDemoRoutes((prev) => syncLiveRouteTracks(prev, scopedInc, vList, sList));
        }
        setZones(gridRes.zones);
        setWeatherGrid(gridRes.gridPoints);
        setShelters(sList);
        setVolunteers(vList.filter((item) => isInJurisdiction(item, adminUser)));
        setMembers(mList.filter((item) => isInJurisdiction(item, adminUser)));
        setAllIncidents(incAll.filter((incident) => isInJurisdiction({
          zoneId: incident.zoneId, targetShelterId: incident.targetShelterId ?? undefined,
        }, adminUser)));
        setCheckins(chkList.filter((item) => isInJurisdiction(item, adminUser)));
        setBroadcasts(brList.filter((alert) => !alert.zoneId ||
          isInJurisdiction({ zoneId: alert.zoneId }, adminUser)));
        setLoadError(false);
      } catch {
        setLoadError(true);
      }
    })().finally(() => { refreshInFlight.current = null; });
    refreshInFlight.current = pending;
    return pending;
  }, [adminUser, campDesk]);

  const stopScenarioSequence = useCallback(() => {
    for (const id of seqTimersRef.current) window.clearTimeout(id);
    seqTimersRef.current = [];
    setSeqState({ running: false, step: 0, total: 4, label: "" });
  }, []);

  useEffect(() => () => stopScenarioSequence(), [stopScenarioSequence]);

  useEffect(() => {
    if (DEMO_AUTH || !demoRoutes.some((track) => track.progress < 1)) return;
    const timer = window.setInterval(() => {
      setDemoRoutes((prev) => advanceLiveRouteTracks(prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [demoRoutes]);

  const displayVolunteers = useMemo(() => {
    if (DEMO_AUTH || demoRoutes.length === 0) return volunteers;
    const byActor = new Map(demoRoutes.map((track) => [track.actorId, track]));
    return volunteers.map((vol) => {
      const route = byActor.get(vol.userId);
      if (!route || route.waypoints.length < 2) return vol;
      const { point } = routePosition(route.waypoints, route.progress);
      return { ...vol, lon: point[0], lat: point[1] };
    });
  }, [volunteers, demoRoutes]);

  useEffect(() => {
    const stored = loadStoredUser();
    if (stored?.role === "admin") setAdminUser(stored);
  }, []);

  useEffect(() => {
    if (!adminUser || !COMMAND_DATA_READY) return;
    void refreshAll();
    return connectRealtime(
      { userId: adminUser.userId, role: "admin" },
      (event) => {
        const incident = event.payload as Incident;
        if (event.event === "CAMP_TASK_ASSIGNED" && incident.targetShelterId === adminUser.scopeId) {
          setActionToast("Incoming shelter handoff assigned.");
        }
        if (event.event === "INCIDENT_UPDATED" && adminUser.adminTier === "HQ" &&
            incident.timeline?.at(-1)?.event === "HQ_BACKUP_REQUESTED") {
          setActionToast(`HQ backup requested in ${incident.zoneName}.`);
        }
        void refreshAll();
      },
      () => { void refreshAll(); }
    );
  }, [adminUser, refreshAll]);

  const selectedIsOpen = allIncidents.some((item) =>
    item.incidentId === selectedIncidentId && isOpenIncident(item));
  useEffect(() => {
    if (!adminUser || !selectedIncidentId || !selectedIsOpen || campDesk) return;
    let active = true;
    api.incidents.nearest(selectedIncidentId).then((near) => {
      if (!active) return;
      setNearestVols(near.volunteers.filter((item) => isInJurisdiction(item, adminUser)));
      setNearestShelters(near.shelters.filter((item) => isInJurisdiction(item, adminUser)));
      setMatchError(false);
    }).catch(() => {
      if (active) setMatchError(true);
    });
    return () => { active = false; };
  }, [adminUser, selectedIncidentId, selectedIsOpen, campDesk, matchRetry]);

  const selectIncident = useCallback((inc: Incident, toggleDropdown = false) => {
    if (inc.incidentId !== selectedIncidentId) {
      setNearestVols([]);
      setNearestShelters([]);
      setMatchError(false);
    }
    setSelectedIncidentId(inc.incidentId);
    setExpandedWarningId((prev) =>
      toggleDropdown && prev === inc.incidentId ? null : inc.incidentId
    );
    setFocusCoords({ lat: inc.lat, lon: inc.lon, zoom: 13.2 });
  }, [selectedIncidentId]);

  const switchScope = async (tier: AdminTier, scopeId: string | null) => {
    if (!DEMO_AUTH || !adminUser?.isJudgeDemo) return;
    const auth = await api.auth.judgeLogin("admin", tier, scopeId);
    await refreshInFlight.current;
    setAllIncidents([]);
    setVolunteers([]);
    setMembers([]);
    setCheckins([]);
    setBroadcasts([]);
    setSelectedIncidentId(null);
    setExpandedWarningId(null);
    setNearestVols([]);
    setNearestShelters([]);
    setMatchError(false);
    setAdminUser(auth.user);
    if (tier === "WARD" && scopeId) {
      const z = zones.find((x) => x.zoneId === scopeId);
      if (z) setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 });
    } else if (tier === "CAMP" && scopeId) {
      const s = shelters.find((x) => x.shelterId === scopeId);
      if (s) setFocusCoords({ lat: s.lat, lon: s.lon, zoom: 13.4 });
    } else {
      setFocusCoords({ lat: 25.61, lon: 85.145, zoom: 12.1 });
    }
    setActionToast(`Authority switched to ${tier}${scopeId ? ` · ${scopeId}` : " · All Patna"}`);
  };

  const activeIncidents = useMemo(
    () => allIncidents.filter(isOpenIncident),
    [allIncidents]
  );

  const selectedIncident = useMemo(
    () => allIncidents.find((i) => i.incidentId === selectedIncidentId) ?? null,
    [allIncidents, selectedIncidentId]
  );

  const canAssignIncident = useCallback(
    (inc: Incident): { allowed: boolean; reason: string } => {
      if (!adminUser) return { allowed: false, reason: "Loading..." };
      if (!isOpenIncident(inc)) return { allowed: false, reason: "This incident is closed." };
      if (adminUser.adminTier === "CAMP") {
        return {
          allowed: false,
          reason: "Camp Desk confirms handoffs only; Ward Officer dispatches responders.",
        };
      }
      if (adminUser.adminTier === "HQ") {
        if (inc.hqBackupRequested) {
          return { allowed: true, reason: "HQ Backup requested — dispatch unlocked" };
        }
        return {
          allowed: false,
          reason: "Subsidiarity: Ward Officer owns local dispatch unless backup is requested.",
        };
      }
      if (adminUser.adminTier !== "WARD" || !adminUser.scopeId || inc.zoneId !== adminUser.scopeId) {
        return { allowed: false, reason: "Outside your ward jurisdiction." };
      }
      return { allowed: true, reason: "Ward Officer authorized for local dispatch" };
    },
    [adminUser]
  );

  const canConfirmCampHandoff = useCallback(
    (inc: Incident): boolean => {
      if (!adminUser || adminUser.adminTier !== "CAMP") return false;
      return Boolean(adminUser.scopeId && inc.targetShelterId === adminUser.scopeId && isOpenIncident(inc));
    },
    [adminUser]
  );

  const handleAssign = async (vol: NearestVolunteer) => {
    if (!selectedIncident || !canAssignIncident(selectedIncident).allowed) return;
    setBusy(true);
    try {
      const targetShelterId = nearestShelters[0]?.shelterId ?? null;
      await api.incidents.assign(selectedIncident.incidentId, {
        volunteerId: vol.userId,
        targetShelterId,
        reliefItems:
          selectedIncident.type === "UNHOUSED"
            ? ["2 Thermal Blankets", "1 Shelter Cot"]
            : ["Emergency Thermal Kit"],
      });
      setActionToast(`Dispatched ${vol.name} (${vol.distanceM}m) to ${selectedIncident.reporterName}`);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the incident action.");
    } finally {
      setBusy(false);
    }
  };

  const handleResolveIncident = async (incidentId: string) => {
    const incident = allIncidents.find((item) => item.incidentId === incidentId);
    if (!adminUser || !incident || !canAssignIncident(incident).allowed) return;
    setBusy(true);
    try {
      await api.incidents.updateStatus(incidentId, {
        status: "RESOLVED",
        actorId: adminUser.userId,
        note: "Marked resolved from Command Center",
      });
      setActionToast(`Service ${incidentId} marked completed`);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the incident action.");
    } finally {
      setBusy(false);
    }
  };

  const handleRequestBackup = async (incidentId: string, zoneName: string) => {
    setBusy(true);
    try {
      await api.incidents.requestBackup(
        incidentId,
        `${campDesk ? "Camp desk" : "Ward coordinator"} in ${zoneName} requested HQ backup`
      );
      setActionToast(`Escalated ${incidentId} to HQ Command`);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the incident action.");
    } finally {
      setBusy(false);
    }
  };

  const handleCampStatus = async (incidentId: string, campStatus: CampStatus) => {
    setBusy(true);
    try {
      await api.incidents.updateCampStatus(incidentId, { campStatus });
      setActionToast(`Shelter handoff updated -> ${campStatus}`);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the incident action.");
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerCheckin = async (zoneId: string) => {
    setBusy(true);
    try {
      const res = await api.checkins.trigger(zoneId);
      setActionToast(`${res.triggeredCount} senior check-in(s) created`);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the weather action.");
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateColdSnap = async () => {
    setBusy(true);
    try {
      const target = zones.find((z) => z.zoneId === simZoneId);
      const res = await api.simulator.triggerColdSnap({
        zoneId: simZoneId,
        tempDropC: -11.4,
        newTempC: 3.1,
        visibilityM: 120,
        triggerSeniorCheckins: true,
      });
      setFocusCoords({ lat: res.zone.lat, lon: res.zone.lon, zoom: 12.6 });
      setActionToast(
        `Simulated -11.4°C plunge in ${target?.name ?? simZoneId} (${res.triggeredCheckins.length} check-ins fired)`
      );
      setShowSimModal(false);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the weather action.");
    } finally {
      setBusy(false);
    }
  };

  const handleStartScenarioSequence = () => {
    if (!adminUser || adminUser.adminTier !== "HQ") return;
    stopScenarioSequence();
    if (DEMO_AUTH) {
      mockResetDb();
      setShowSimModal(false);
      setActionToast("Staggered Patna simulation restarted (triggers every 3–8s)");
      void refreshAll();
      return;
    }

    const beats: Array<{ delayMs: number; label: string; run: () => Promise<void> }> = [
      {
        delayMs: 0,
        label: "Triggering -11.4°C Kankarbagh plunge & senior check-ins",
        run: async () => {
          await api.simulator.triggerColdSnap({
            zoneId: simZoneId,
            tempDropC: -11.4,
            newTempC: 6.4,
            visibilityM: 95,
            triggerSeniorCheckins: true,
          });
        },
      },
      {
        delayMs: 7000,
        label: "Logging bystander unhoused pin near Chiraiyatand Overbridge",
        run: async () => {
          await api.reports.unhoused({
            reporterId: adminUser.userId,
            reporterName: "Patrol Unit PT-04",
            lat: 25.5952,
            lon: 85.1608,
            peopleCount: 3,
            needsBlanket: true,
            needsMedical: false,
            notes: "3 stranded outdoor workers near Chiraiyatand Overbridge",
          });
        },
      },
      {
        delayMs: 15000,
        label: "Dispatching Kumhrar respiratory SOS escalation (Step Functions 8s)",
        run: async () => {
          await api.incidents.createSos({
            userId: adminUser.userId,
            reporterName: "Rajendra Prasad (71)",
            lat: 25.5942,
            lon: 85.1893,
            lang: "en",
            symptomNotes: "Acute winter asthma flare in dense fog",
            demoFastMode: true,
          });
        },
      },
      {
        delayMs: 23000,
        label: "Publishing city-wide critical shelter advisory",
        run: async () => {
          await api.broadcasts.send({
            senderTier: "HQ",
            zoneId: null,
            message: "Severe cold plunge & 95m fog in South Patna — shelters & relief vans active.",
            severity: "CRITICAL",
          });
        },
      },
    ];

    setShowSimModal(false);
    setSeqState({ running: true, step: 0, total: beats.length, label: beats[0].label });

    beats.forEach((beat, index) => {
      const id = window.setTimeout(async () => {
        setSeqState({ running: true, step: index + 1, total: beats.length, label: beat.label });
        try {
          await beat.run();
          await refreshAll();
          if (index === beats.length - 1) {
            setSeqState({ running: false, step: beats.length, total: beats.length, label: "Sequence complete" });
            setActionToast("Time-paced 4-stage live AWS scenario complete");
          }
        } catch (err) {
          stopScenarioSequence();
          setActionToast(err instanceof Error ? err.message : "Live scenario beat failed.");
        }
      }, beat.delayMs);
      seqTimersRef.current.push(id);
    });
  };

  const handleResetSimulation = async () => {
    setBusy(true);
    try {
      await api.simulator.reset();
      setFocusCoords({ lat: 25.61, lon: 85.145, zoom: 12.1 });
      setActionToast("Live 35-pt Open-Meteo weather restored");
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the weather action.");
    } finally {
      setBusy(false);
    }
  };

  const handleSendAdvisory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUser || !advMessage.trim()) return;
    setBusy(true);
    try {
      await api.broadcasts.send({
        senderTier: adminUser.adminTier ?? "HQ",
        zoneId: adminUser.adminTier === "WARD" ? adminUser.scopeId ?? null : null,
        message: advMessage.trim(),
        severity: advSeverity,
      });
      setAdvMessage("");
      setActionToast("Advisory published");
      setShowSimModal(false);
      await refreshAll();
    } catch (error) {
      setActionToast(error instanceof Error ? error.message : "Unable to complete the weather action.");
    } finally {
      setBusy(false);
    }
  };

  const sortedZones = useMemo(
    () => [...zones].sort((a, b) => a.deltaT6h - b.deltaT6h),
    [zones]
  );

  const filteredZonesBySearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedZones;
    return sortedZones.filter(
      (z) => z.name.toLowerCase().includes(q) || z.wardCode.toLowerCase().includes(q)
    );
  }, [sortedZones, searchQuery]);

  const scopedActiveIncidents = useMemo(() => {
    if (!adminUser) return activeIncidents;
    return activeIncidents.filter((inc) =>
      isInJurisdiction(
        { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
        adminUser
      )
    );
  }, [activeIncidents, adminUser]);

  // Separate Tier-1 SOS Emergencies from Tier-2 UNHOUSED Volunteer Outreach Notices
  const urgentSosCalls = useMemo(
    () => scopedActiveIncidents.filter((inc) => inc.type !== "UNHOUSED"),
    [scopedActiveIncidents]
  );
  const unhousedNotices = useMemo(
    () => scopedActiveIncidents.filter((inc) => inc.type === "UNHOUSED"),
    [scopedActiveIncidents]
  );

  // Ranked Priority Queue: ONLY Urgent SOS & Med-Check calls elevate to the Live Emergency Carousel
  const prioritizedEmergencies = useMemo(() => {
    return [...urgentSosCalls].sort((a, b) => {
      const unA = a.assignedVolunteer ? 1 : 0;
      const unB = b.assignedVolunteer ? 1 : 0;
      if (unA !== unB) return unA - unB;
      if (b.triage.severityScore !== a.triage.severityScore) {
        return b.triage.severityScore - a.triage.severityScore;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [urgentSosCalls]);

  const activeEmergency =
    selectedIncident && isOpenIncident(selectedIncident) && selectedIncident.type !== "UNHOUSED"
      ? selectedIncident
      : prioritizedEmergencies[0] ?? null;
  const emergencyIdx = activeEmergency
    ? Math.max(0, prioritizedEmergencies.findIndex((i) => i.incidentId === activeEmergency.incidentId))
    : 0;
  const emergencyZoneWeather = activeEmergency
    ? zones.find((z) => z.zoneId === activeEmergency.zoneId) ?? null
    : null;
  const nextUnassigned = prioritizedEmergencies.find(
    (i) => !i.assignedVolunteer && i.incidentId !== activeEmergency?.incidentId
  );

  const serviceOps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allIncidents
      .filter((i) => i.assignedVolunteer || i.targetShelterId || i.status === "RESOLVED")
      .filter(
        (i) =>
          !q ||
          i.reporterName.toLowerCase().includes(q) ||
          i.zoneName.toLowerCase().includes(q) ||
          (i.assignedVolunteer?.name.toLowerCase().includes(q) ?? false)
      )
      .sort((a, b) => Number(a.status === "RESOLVED") - Number(b.status === "RESOLVED"));
  }, [allIncidents, searchQuery]);

  const ongoingCount = serviceOps.filter(isOpenIncident).length;
  const completedCount = serviceOps.filter((i) => i.status === "RESOLVED").length;

  // Dynamic rescue funnel metrics (Card 1 Row 1)
  const ringing500Count = activeIncidents.filter((i) => i.status === "RINGING_500M").length;
  const escalated2kmCount = activeIncidents.filter((i) => i.status === "ESCALATED_2KM").length;
  const dispatchedCount = activeIncidents.filter(
    (i) => i.status === "DISPATCHED" || i.status === "EN_ROUTE"
  ).length;
  // Action-tiered scalability: only explicit NEED_RUNNER outreach requests hit the HUD
  const needRunnerCount = checkins.filter((c) => c.status === "NEED_RUNNER").length;
  const trustedContactAlerted = checkins.filter((c) => c.status === "PENDING").length;

  const readyResponders = volunteers.filter((v) => v.available).length;
  const unassignedSos = urgentSosCalls.filter(
    (i) => !i.assignedVolunteer && i.status !== "RESOLVED"
  ).length;

  const coldestZone = sortedZones[0] ?? null;
  const minFogM = zones.length ? Math.min(...zones.map((z) => z.visibilityM)) : 1200;

  const scopedShelters = useMemo(
    () => shelters.filter((shelter) => isInJurisdiction(shelter, adminUser)),
    [shelters, adminUser]
  );
  const totalOpenBeds = scopedShelters.reduce((acc, s) => acc + s.bedsOpen, 0);
  const totalBedsCap = scopedShelters.reduce((acc, s) => acc + s.bedsTotal, 0);
  const bedReadyPct = totalBedsCap ? Math.round((totalOpenBeds / totalBedsCap) * 100) : 0;
  const totalBlankets = scopedShelters.reduce((acc, s) => acc + s.blanketsOpen, 0);
  const sortedShelters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedShelters
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.address.toLowerCase().includes(q))
      .sort((a, b) => a.bedsOpen / Math.max(1, a.bedsTotal) - b.bedsOpen / Math.max(1, b.bedsTotal));
  }, [scopedShelters, searchQuery]);
  const hasSim = zones.some((z) => z.isSimulated);

  // Auto-scaled SVG thermal curve across all Patna zones (dynamic min-max window)
  const zoneTemps = sortedZones.map((z) => z.tempC);
  const minT = zoneTemps.length ? Math.min(...zoneTemps) - 0.6 : 10;
  const maxT = zoneTemps.length ? Math.max(...zoneTemps) + 0.6 : 16;
  const spanT = Math.max(1.2, maxT - minT);

  const sparkPoints = sortedZones.slice(0, 10).map((z, idx) => {
    const x = 14 + idx * 32;
    const norm = Math.max(0.06, Math.min(0.94, (z.tempC - minT) / spanT));
    const y = 66 - norm * 52;
    return { x, y, z };
  });
  const sparkPath =
    sparkPoints.length > 1
      ? sparkPoints.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ")
      : "";

  if (adminUser && !COMMAND_DATA_READY) {
    return (
      <main className="grid min-h-screen place-content-center gap-4 p-6 text-slate-200">
        <p role="alert">The live Command Center requires Weather Shield and SOS Dispatch to be enabled.</p>
        <SignOutButton />
      </main>
    );
  }

  if (!adminUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#061224] text-sm font-light text-sky-200/70">
        Loading Patna Command Surface...
      </div>
    );
  }

  const currentScopeValue =
    adminUser.adminTier === "HQ"
      ? "HQ"
      : `${adminUser.adminTier}:${adminUser.scopeId ?? ""}`;

  const handleScopeSelect = (val: string) => {
    if (val === "HQ") return switchScope("HQ", null);
    const [tier, id] = val.split(":");
    switchScope(tier as AdminTier, id || null);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#08182d] text-slate-100 select-none">
      {(loadError || matchError) && (
        <div role="alert" className="fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-slate-950 px-4 py-2 text-sm text-amber-200">
          {loadError ? <>Command data could not be refreshed. <button className="underline" onClick={refreshAll}>Retry</button></> :
            <>Responder matches could not be loaded. <button className="underline" onClick={() => setMatchRetry((value) => value + 1)}>Retry</button></>}
        </div>
      )}
      {actionToast && (
        <div role="status" className="fixed bottom-16 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-slate-950 px-4 py-2 text-sm text-sky-100">
          {actionToast} <button className="underline" onClick={() => setActionToast(null)}>Dismiss</button>
        </div>
      )}
      {/* FULL-BLEED BACKGROUND BLUEPRINT MAP */}
      <div className="fixed inset-0 z-0">
        <PatnaTacticalMap
          adminUser={adminUser}
          zones={zones}
          weatherGrid={weatherGrid}
          shelters={shelters}
          volunteers={displayVolunteers}
          members={members}
          incidents={activeIncidents}
          demoRoutes={demoRoutes}
          selectedIncidentId={selectedIncidentId}
          focusCoords={focusCoords}
          mapActionsRef={mapActionsRef}
          onSelectIncident={selectIncident}
          onSelectZone={(z) => setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 })}
        />
      </div>

      {/* Subtle top edge scrim so white nav links never clash with underlying Patna street labels */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[5] h-16 bg-gradient-to-b from-[#040d1d]/85 via-[#040d1d]/40 to-transparent" />

      {/* FLOATING HUD SHELL */}
      <div className="pointer-events-none relative z-10 flex h-full w-full flex-col p-3.5">
        {/* TOP TRANSPARENT NAVBAR */}
        <header className="pointer-events-auto flex h-11 shrink-0 items-center justify-between px-2">
          <div className="flex items-center gap-7">
            <Link href="/" className="flex items-center gap-2.5 text-white/95 hover:text-white">
              <svg className="h-5 w-5 text-sky-200" viewBox="0 0 24 24" fill="currentColor">
                <path d="M5 18L11 4h2.5L7.5 18H5zm5.5 0L16.5 4H19l-6 14h-2.5z" />
              </svg>
              <span className="text-sm font-medium tracking-tight">FrostPulse</span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex">
              <button
                type="button"
                onClick={() => setActiveNav("LIVE")}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-normal transition ${
                  activeNav === "LIVE"
                    ? "bg-white/10 text-white backdrop-blur-md"
                    : "text-white/65 hover:text-white"
                }`}
              >
                Live Map
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveNav("TREE");
                  setShowTreeModal(true);
                }}
                className="rounded-full px-3.5 py-1.5 text-[13px] font-normal text-white/65 transition hover:text-white"
              >
                Thermal Tree
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveNav("SERVICES");
                  setShowServicesModal(true);
                }}
                className="rounded-full px-3.5 py-1.5 text-[13px] font-normal text-white/65 transition hover:text-white"
              >
                Services Log
              </button>
              {!campDesk && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav("CHECKINS");
                    setShowCheckinsModal(true);
                  }}
                  className="rounded-full px-3.5 py-1.5 text-[13px] font-normal text-white/65 transition hover:text-white"
                >
                  Outreach
                </button>
              )}
              <Link
                href="/app"
                className="rounded-full px-3.5 py-1.5 text-[13px] font-normal text-white/65 transition hover:text-white"
              >
                Citizen PWA
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-1.5 backdrop-blur-md lg:flex">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Patna unit or ward"
                className="w-40 bg-transparent text-xs font-light text-white placeholder:text-white/45 outline-none"
              />
              <svg className="h-3.5 w-3.5 text-white/60" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
            </div>

            {seqState.running && adminUser.adminTier === "HQ" && (
              <button
                type="button"
                onClick={stopScenarioSequence}
                title={seqState.label}
                className="flex h-8 items-center gap-1.5 rounded-full bg-red-500/20 px-3 text-xs font-normal text-red-100 backdrop-blur-md hover:bg-red-500/30"
              >
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-red-400" />
                Live Seq {seqState.step}/{seqState.total} · Stop
              </button>
            )}

            {hasSim && adminUser.adminTier === "HQ" && (
              <button
                type="button"
                disabled={busy}
                onClick={handleResetSimulation}
                className="rounded-full bg-amber-500/20 px-3 py-1.5 text-xs font-normal text-amber-200 backdrop-blur-md hover:bg-amber-500/30"
              >
                Reset Live Grid
              </button>
            )}

            {!campDesk && (
              <button
                type="button"
                onClick={() => setShowSimModal(true)}
                title="Cold-Snap Simulator & Advisories"
                className="flex h-8 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-xs font-normal text-white/90 backdrop-blur-md transition hover:bg-white/15"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                {adminUser.adminTier === "HQ" ? "Simulate" : "Advisories"}
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpandedAlertTab(expandedAlertTab === "INCIDENTS" ? "ADVISORIES" : "INCIDENTS")}
              title="Toggle SOS / Advisories"
              className="relative flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-white/80 backdrop-blur-md hover:bg-white/15"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {scopedActiveIncidents.length > 0 && (
                <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-red-500" />
              )}
            </button>

            <div className="flex items-center gap-2 rounded-full bg-white/[0.06] py-1 pr-3 pl-1.5 backdrop-blur-md">
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-400/20 text-[10px] font-medium text-sky-200">
                {adminUser.adminTier ?? "HQ"}
              </div>
              <span className="text-xs font-normal text-white/90">
                {adminUser.name.split(" ")[0]}
              </span>
              <span className="mx-1 h-3 w-[1px] bg-white/15" />
              <SignOutButton />
            </div>
          </div>
        </header>

        {/* FLOATING 4-CARD BORDERLESS BENTO WORKSPACE */}
        <div className="mt-2 flex min-h-0 flex-1 gap-4 overflow-hidden">
          {/* CARD 1: CONSOLIDATED LEFT DOCK (Live Funnel + KPIs + Thermal Curve + Live Neural Thread Tree) */}
          <aside className="fp-glass-dock pointer-events-auto flex h-full w-[355px] shrink-0 flex-col gap-1.5 overflow-hidden rounded-[22px] p-2 xl:w-[375px]">
            {/* Row 1: 4 Dynamic Rescue Funnel Pills */}
            <div className="grid shrink-0 grid-cols-4 gap-1.5">
              {[
                { label: `${ringing500Count} Ringing`, accent: ringing500Count > 0 },
                { label: `${escalated2kmCount} Esc 2km`, accent: escalated2kmCount > 0 },
                { label: `${dispatchedCount} EnRoute`, accent: false },
                { label: `${needRunnerCount} HelpReq`, accent: needRunnerCount > 0 },
              ].map((pill) => (
                <div
                  key={pill.label}
                  className={`flex h-8 items-center justify-center rounded-xl text-[11px] font-normal ${
                    pill.accent ? "bg-red-500/20 text-red-200" : "fp-subcard text-white/80"
                  }`}
                >
                  {pill.label}
                </div>
              ))}
            </div>

            {/* Row 2: Semantic Operational KPIs (Responders Ready vs Unassigned SOS) */}
            <div className="grid shrink-0 grid-cols-2 gap-1.5">
              <div className="fp-subcard flex items-center justify-between rounded-2xl px-3.5 py-2">
                <div className="flex flex-col gap-0.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
                  <span className="text-[11px] font-normal text-white/65">Responders</span>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-light tracking-tight text-white/95">
                    {readyResponders}
                  </span>
                  <span className="ml-1 text-[11px] font-light text-white/45">
                    /{volunteers.length}
                  </span>
                </div>
              </div>

              <div className="fp-subcard flex items-center justify-between rounded-2xl px-3.5 py-2">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] text-red-400">▲</span>
                  <span className="text-[11px] font-normal text-white/65">Unassigned</span>
                </div>
                <span className="text-2xl font-light tracking-tight text-white/95">
                  {unassignedSos}
                </span>
              </div>
            </div>

            {/* Row 3: Auto-Scaled 6h Patna Thermal Curve & Fog Visibility Floor */}
            <div className="fp-subcard flex shrink-0 flex-col justify-between rounded-2xl p-3">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[11px] font-normal text-white/55">
                    Coldest Pocket & Fog Floor
                  </p>
                  <div className="mt-0.5 flex items-baseline gap-2.5">
                    <span className="text-[24px] leading-none font-light tracking-tight text-white">
                      {coldestZone ? `${coldestZone.tempC}°C` : "13.3°C"}
                    </span>
                    <span className="text-[11px] font-normal text-sky-200/75">
                      {coldestZone?.name.split(" ")[0] ?? "Patna"}
                    </span>
                    <span
                      className={`text-[11px] font-normal ${
                        minFogM <= 250 ? "text-red-300" : "text-white/50"
                      }`}
                    >
                      · Vis {minFogM}m
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTreeModal(true)}
                  title="Expand Full Ward Drop Tree"
                  className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.06] text-[11px] text-white/75 hover:bg-white/15 hover:text-white"
                >
                  ↗
                </button>
              </div>

              <div className="mt-1.5 h-[62px] w-full">
                <svg viewBox="0 0 320 72" className="h-full w-full overflow-visible">
                  <defs>
                    <linearGradient id="fpSparkFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {[16, 36, 56].map((yLine) => (
                    <line
                      key={yLine}
                      x1="6"
                      y1={yLine}
                      x2="314"
                      y2={yLine}
                      stroke="rgba(148,197,255,0.1)"
                      strokeDasharray="2 3"
                    />
                  ))}
                  {sparkPath && (
                    <>
                      <path
                        d={`${sparkPath} L ${sparkPoints[sparkPoints.length - 1].x} 68 L ${sparkPoints[0].x} 68 Z`}
                        fill="url(#fpSparkFill)"
                      />
                      <path d={sparkPath} fill="none" stroke="#7dd3fc" strokeWidth="1.6" />
                    </>
                  )}
                  {sparkPoints.map((pt) => (
                    <circle
                      key={pt.z.zoneId}
                      cx={pt.x}
                      cy={pt.y}
                      r={pt.z.riskLevel === "CRITICAL" ? 3.5 : 2.3}
                      fill={pt.z.riskLevel === "CRITICAL" ? "#f87171" : "#fbbf24"}
                      className="cursor-pointer"
                      onClick={() => setFocusCoords({ lat: pt.z.lat, lon: pt.z.lon, zoom: 12.6 })}
                    />
                  ))}
                </svg>
              </div>
            </div>

            {/* Row 4: Live Neural-Network Thermal Drop Thread Tree (Centered compact fit) */}
            <div className="fp-subcard flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl p-2">
              <div className="mb-1 flex shrink-0 items-center justify-between px-1.5">
                <span className="text-[11px] font-normal text-white/65">
                  Live Ward Drop Threads
                </span>
                <button
                  type="button"
                  onClick={() => setShowTreeModal(true)}
                  className="text-[10.5px] font-light text-amber-200/80 hover:text-amber-100"
                >
                  Expand ↗
                </button>
              </div>

              <LiveThermalThread
                zones={filteredZonesBySearch}
                shelters={shelters}
                adminUser={adminUser}
                onFocusZone={(z) => setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 })}
                onTriggerCheckin={handleTriggerCheckin}
              />
            </div>

            {/* Row 5: Wider Standby Relief Units Strip (One-click locate + zone) */}
            <div className="fp-subcard flex shrink-0 flex-col gap-1.5 rounded-2xl px-3 py-2.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-normal text-white/65">Standby Relief Drivers</span>
                <span className="font-light text-emerald-300/80">
                  {volunteers.filter((v) => v.unitRole === "RELIEF_DRIVER" && v.available).length} ready
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {volunteers
                  .filter((v) => v.unitRole === "RELIEF_DRIVER" && v.available)
                  .slice(0, 4)
                  .map((drv) => {
                    const zName = zones.find((z) => z.zoneId === drv.zoneId)?.name.split(" ")[0] ?? "Patna";
                    return (
                      <button
                        key={drv.userId}
                        type="button"
                        onClick={() => setFocusCoords({ lat: drv.lat, lon: drv.lon, zoom: 13.5 })}
                        title={`${drv.name} (${drv.vehicle ?? "Relief Van"}) · Click to locate`}
                        className="flex items-center justify-between gap-1.5 rounded-xl bg-white/[0.055] px-2.5 py-1.5 text-left transition hover:bg-amber-400/20"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                          <span className="truncate text-[11px] font-normal text-white/90">
                            {drv.name.split(" ")[0]}
                          </span>
                        </span>
                        <span className="shrink-0 text-[9.5px] font-light text-white/50">
                          {zName}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          </aside>

          {/* RIGHT AREA: Open Center Map Stage + Card 2 (Warning) + Cards 3 & 4 (Check-Ins + Ongoing/Completed Services) */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-between gap-4">
            {/* UPPER ROW: Open Center Map Stage + Card 2 (Warning) */}
            <div className="flex min-h-0 flex-1 items-start justify-between gap-5 pt-1">
              <div className="flex h-full min-w-0 flex-1 flex-col justify-between pb-1">
                {/* Floating Title & Compact Scope Pill (pointer-events-none wrapper keeps surrounding open map 100% interactive) */}
                <div className="pointer-events-none pl-2">
                  <h1 className="w-fit text-[28px] leading-tight font-light tracking-tight text-white/95 xl:text-[32px]">
                    Cold-Wave Command
                  </h1>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <div className="fp-glass pointer-events-auto flex w-fit items-center gap-2 rounded-xl px-3 py-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                      <select
                        disabled={!DEMO_AUTH || !adminUser.isJudgeDemo}
                        value={currentScopeValue}
                        onChange={(e) => handleScopeSelect(e.target.value)}
                        className="bg-transparent text-xs font-normal text-sky-50 outline-none disabled:opacity-70"
                      >
                        <option value="HQ" className="bg-[#08182d] text-white">
                          HQ · All Patna
                        </option>
                        {zones.map((z) => (
                          <option key={z.zoneId} value={`WARD:${z.zoneId}`} className="bg-[#08182d] text-white">
                            Ward · {z.wardCode} {z.name}
                          </option>
                        ))}
                        {shelters.slice(0, 12).map((s) => (
                          <option key={s.shelterId} value={`CAMP:${s.shelterId}`} className="bg-[#08182d] text-white">
                            Camp · {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                  </div>
                </div>

                {/* Priority Emergency Queue Carousel (ISO-3864 Crimson HUD Card) + Map Zoom Controls */}
                <div className="flex flex-col items-start gap-3 pl-2">
                  {activeEmergency && (
                    <div className="fp-glass-emergency pointer-events-auto w-[286px] rounded-2xl p-3.5">
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/25 px-2 py-0.5 font-medium text-red-100">
                          <span className="h-1.5 w-1.5 animate-ping rounded-full bg-[#ff3b30]" />
                          LIVE EMERGENCY
                        </span>

                        {prioritizedEmergencies.length > 1 ? (
                          <div className="flex items-center gap-1 rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] text-white/90">
                            <button
                              type="button"
                              onClick={() => {
                                const prev =
                                  prioritizedEmergencies[
                                    (emergencyIdx - 1 + prioritizedEmergencies.length) %
                                      prioritizedEmergencies.length
                                  ];
                                if (prev) selectIncident(prev);
                              }}
                              title="Previous Emergency"
                              className="px-1 text-white/70 hover:text-white"
                            >
                              ‹
                            </button>
                            <span className="font-light">
                              {emergencyIdx + 1}/{prioritizedEmergencies.length}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const next =
                                  prioritizedEmergencies[
                                    (emergencyIdx + 1) % prioritizedEmergencies.length
                                  ];
                                if (next) selectIncident(next);
                              }}
                              title="Next Emergency"
                              className="px-1 text-white/70 hover:text-white"
                            >
                              ›
                            </button>
                          </div>
                        ) : (
                          <span className="font-light text-red-100/80">
                            Vis {emergencyZoneWeather?.visibilityM ?? 650}m
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 truncate text-[13px] font-medium text-white">
                        {activeEmergency.reporterName} · {activeEmergency.zoneName}
                      </p>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] font-light text-red-200">
                        <span className="truncate">
                          {activeEmergency.stepFunction?.stage ?? activeEmergency.status}
                        </span>
                        <span className="shrink-0 text-red-100/75">
                          Sev {activeEmergency.triage.severityScore}/10 · Vis{" "}
                          {emergencyZoneWeather?.visibilityM ?? 650}m
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            LIVE_ENDPOINTS.voice
                              ? speakRemoteBrief(
                                  () => api.voice.incident(activeEmergency.incidentId, "en"),
                                  activeEmergency.triage.englishVoiceScript,
                                  "en"
                                )
                              : speakBrief(
                                  activeEmergency.triage.englishVoiceScript,
                                  "en",
                                  activeEmergency.audioUrl
                                )
                          }
                          className="flex-1 rounded-xl bg-[#ef4444] py-1.5 text-[11px] font-medium text-white shadow-sm transition hover:bg-[#f87171]"
                        >
                          ▶ AI Triage Call
                        </button>
                        {nextUnassigned ? (
                          <button
                            type="button"
                            onClick={() => selectIncident(nextUnassigned)}
                            title="Jump to next unassigned emergency"
                            className="rounded-xl bg-amber-400/20 px-2.5 py-1.5 text-[11px] font-normal text-amber-100 hover:bg-amber-400/35"
                          >
                            Next SOS →
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setFocusCoords({
                                lat: activeEmergency.lat,
                                lon: activeEmergency.lon,
                                zoom: 13.8,
                              })
                            }
                            className="rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] text-white/90 hover:bg-white/20"
                          >
                            Locate
                          </button>
                        )}
                      </div>

                      {/* Multi-emergency indicator dots */}
                      {prioritizedEmergencies.length > 1 && (
                        <div className="mt-2 flex items-center gap-1">
                          {prioritizedEmergencies.slice(0, 8).map((item) => {
                            const active = item.incidentId === activeEmergency.incidentId;
                            return (
                              <button
                                key={item.incidentId}
                                type="button"
                                onClick={() => selectIncident(item)}
                                title={`${item.reporterName} (${item.zoneName})`}
                                className={`h-1 rounded-full transition-all ${
                                  active
                                    ? "w-4 bg-white"
                                    : !item.assignedVolunteer
                                      ? "w-1.5 bg-[#ff3b30]/80 hover:bg-red-300"
                                      : "w-1.5 bg-white/30 hover:bg-white/60"
                                }`}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pointer-events-auto flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => mapActionsRef.current?.zoomIn()}
                        title="Zoom In"
                        className="fp-glass flex h-8 w-8 items-center justify-center rounded-xl text-sm font-light text-white hover:bg-white/15"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => mapActionsRef.current?.reset()}
                        title="Recenter Patna"
                        className="fp-glass flex h-8 w-8 items-center justify-center rounded-xl text-xs text-sky-100 hover:bg-white/15"
                      >
                        ◎
                      </button>
                      <button
                        type="button"
                        onClick={() => mapActionsRef.current?.zoomOut()}
                        title="Zoom Out"
                        className="fp-glass flex h-8 w-8 items-center justify-center rounded-xl text-sm font-light text-white hover:bg-white/15"
                      >
                        −
                      </button>
                    </div>

                    {/* Intuitive Low-Poly 3D Map Legend + Glacial Cold Scale */}
                    <div className="fp-glass hidden items-center gap-2.5 rounded-xl px-2.5 py-1 text-[10.5px] font-light text-white/85 lg:flex">
                      <span className="flex items-center gap-1" title="Urgent SOS Call (Pulsing Red Beacon)">
                        <span
                          className="inline-flex scale-[0.72]"
                          dangerouslySetInnerHTML={{ __html: lowPolySosGemSvg(true) }}
                        />
                        SOS
                      </span>
                      <span className="flex items-center gap-1" title="Unhoused Person Outreach Notice">
                        <span
                          className="inline-flex scale-[0.78]"
                          dangerouslySetInnerHTML={{ __html: lowPolyUnhousedSvg(true) }}
                        />
                        Unhoused
                      </span>
                      <span className="flex items-center gap-1" title="Relief Rescue Van (Orange)">
                        <span
                          className="inline-flex scale-[0.72]"
                          dangerouslySetInnerHTML={{ __html: lowPolyVanSvg(true, false) }}
                        />
                        Driver
                      </span>
                      <span className="flex items-center gap-1" title="Community Volunteer (Magenta)">
                        <span
                          className="inline-flex scale-[0.85]"
                          dangerouslySetInnerHTML={{ __html: lowPolyVolunteerSvg(true) }}
                        />
                        Vol
                      </span>
                      <span className="flex items-center gap-1" title="Night Shelter (Emerald Cabin)">
                        <span
                          className="inline-flex scale-[0.72]"
                          dangerouslySetInnerHTML={{ __html: lowPolyShelterSvg(true) }}
                        />
                        Shelter
                      </span>
                      <span className="flex items-center gap-1" title="24×7 Clinic (White Medical Cross)">
                        <span
                          className="inline-flex scale-[0.72]"
                          dangerouslySetInnerHTML={{ __html: lowPolyClinicSvg(true) }}
                        />
                        Clinic
                      </span>
                      <span className="h-3 w-[1px] bg-white/15" />
                      <span className="flex items-center gap-1.5 text-[10px] text-white/65">
                        Mild
                        <span
                          style={{
                            background:
                              "linear-gradient(90deg, #0f2947 0%, #0284c7 40%, #38bdf8 72%, #e0f2fe 100%)",
                          }}
                          className="h-1.5 w-11 rounded-full"
                        />
                        <span className="text-sky-100">Freeze</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* CARD 2: BORDERLESS TOP-RIGHT WARNING / REQUESTS PANEL (Dual independent scroll blocks) */}
              <div className="fp-glass-warn pointer-events-auto flex max-h-[325px] w-[285px] shrink-0 flex-col overflow-hidden rounded-[22px] p-3.5 xl:max-h-[365px] xl:w-[305px]">
                <div className="flex shrink-0 items-center justify-between pb-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAlertTab(expandedAlertTab === "INCIDENTS" ? "ADVISORIES" : "INCIDENTS")
                    }
                    className="flex items-center gap-1.5 text-left text-sm font-normal text-white/90 hover:text-white"
                  >
                    <span>Warning</span>
                    <span className="text-xs font-light text-white/45">
                      {expandedAlertTab === "INCIDENTS"
                        ? `· SOS (${urgentSosCalls.length})`
                        : `· Advisories (${broadcasts.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAlertTab(expandedAlertTab === "INCIDENTS" ? "ADVISORIES" : "INCIDENTS")
                    }
                    title="Switch between Active Requests & Advisories"
                    className="text-xs text-white/50 hover:text-white"
                  >
                    ⌃
                  </button>
                </div>

                {expandedAlertTab === "INCIDENTS" ? (
                  <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
                    {/* Block 1: Tier-1 Active SOS Calls (independent scroll) */}
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                      <div className="mb-1.5 flex shrink-0 items-center gap-1.5 px-0.5 text-[11px] font-light text-white/60">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400/80" />
                        <span>Active SOS Calls ({urgentSosCalls.length} urgent)</span>
                      </div>

                      <div className="fp-scroll min-h-0 flex-1 space-y-2 overflow-y-auto">
                        {urgentSosCalls.map((inc) => {
                          const inScope = isInJurisdiction(
                            { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                            adminUser
                          );
                          const isSel = inc.incidentId === expandedWarningId;
                          const guard = canAssignIncident(inc);
                          return (
                            <div
                              key={inc.incidentId}
                              onClick={() => inScope && selectIncident(inc, true)}
                              className={`rounded-2xl p-3 transition ${
                                !inScope
                                  ? "fp-subcard opacity-35"
                                  : isSel
                                    ? "fp-subcard-warn cursor-pointer"
                                    : "fp-subcard cursor-pointer hover:bg-white/[0.08]"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-red-500 text-[9px] font-semibold text-white">
                                    {inc.triage.severityScore}
                                  </span>
                                  <span className="truncate text-[12.5px] font-normal text-white/95">
                                    {inc.reporterName}
                                  </span>
                                </div>
                                <span className="shrink-0 text-[10px] font-light text-white/45">
                                  {isSel ? "⌃" : "⌄"}
                                </span>
                              </div>

                              <p className="mt-0.5 pl-6 text-[10.5px] font-light text-white/50">
                                {inc.zoneName} · {inc.type}
                              </p>
                              {inc.hqBackupRequested && (
                                <p className="mt-0.5 flex items-center gap-1.5 pl-6 text-[10px] font-medium text-amber-300">
                                  <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-400" />
                                  <span className="truncate">
                                    Backup needed ·{" "}
                                    {inc.timeline.filter((entry) => entry.event === "HQ_BACKUP_REQUESTED").at(-1)?.detail ||
                                      "Urgent support requested"}
                                  </span>
                                </p>
                              )}
                              {inc.assignedVolunteer && (
                                <p className="mt-0.5 flex items-center gap-1.5 pl-6 text-[10px] font-normal text-emerald-300">
                                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                                  <span className="truncate">
                                    En route · {inc.assignedVolunteer.name}
                                  </span>
                                </p>
                              )}

                              {isSel && inScope && (
                                <div className="mt-2.5 space-y-2 pl-2">
                                  <div className="border-l border-white/20 pl-2.5">
                                    <p className="text-[11px] font-normal text-white/85">
                                      Bedrock Triage ({inc.triage.severityScore}/10)
                                    </p>
                                    <p className="text-[10.5px] font-light leading-snug text-white/55">
                                      {inc.triage.rationale}
                                    </p>
                                  </div>

                                  <div className="border-l border-white/20 pl-2.5">
                                    <p className="text-[11px] font-normal text-white/80">Recommend</p>
                                    <p className="text-[10.5px] font-light text-white/55">
                                      {guard.allowed && nearestVols[0]
                                        ? `Dispatch ${nearestVols[0].name} (${nearestVols[0].distanceM}m away)`
                                        : guard.reason}
                                    </p>
                                  </div>

                                  {guard.allowed && nearestVols[0] && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleAssign(nearestVols[0]);
                                      }}
                                      className="w-full rounded-xl bg-emerald-400/90 py-1.5 text-[11px] font-medium text-slate-950 transition hover:bg-emerald-300"
                                    >
                                      Dispatch {nearestVols[0].name}
                                    </button>
                                  )}

                                  {(adminUser.adminTier === "WARD" || campDesk) &&
                                    inScope && !inc.hqBackupRequested && (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleRequestBackup(inc.incidentId, inc.zoneName);
                                        }}
                                        className="w-full rounded-xl bg-amber-400/15 py-1.5 text-[11px] font-normal text-amber-200 hover:bg-amber-400/25"
                                      >
                                        Request HQ Backup
                                      </button>
                                    )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Block 2: Dedicated Tier-2 Unhoused Outreach Block (always visible at bottom, own independent scroll) */}
                    {unhousedNotices.length > 0 && (
                      <div className="flex h-[106px] shrink-0 flex-col overflow-hidden border-t border-white/[0.08] pt-2">
                        <div className="mb-1 flex shrink-0 items-center justify-between px-0.5 text-[11px] font-light text-white/60">
                          <span className="flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-400/80" />
                            <span>Unhoused Outreach ({unhousedNotices.length})</span>
                          </span>
                          <span className="text-[9.5px] text-white/40">Tier 2</span>
                        </div>
                        <div className="fp-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto">
                          {unhousedNotices.map((inc) => {
                            const isSel = inc.incidentId === expandedWarningId;
                            const guard = canAssignIncident(inc);
                            return (
                              <div
                                key={inc.incidentId}
                                onClick={() => selectIncident(inc, true)}
                                className={`fp-subcard cursor-pointer rounded-xl px-2.5 py-1.5 transition ${
                                  isSel ? "bg-amber-400/15" : "hover:bg-white/[0.08]"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="h-1.5 w-1.5 shrink-0 rotate-45 rounded-[1px] bg-amber-300" />
                                    <span className="truncate text-[11.5px] font-normal text-white/90">
                                      {inc.reporterName}
                                    </span>
                                  </div>
                                  <span className="shrink-0 text-[9.5px] font-light text-white/50">
                                    {inc.zoneName}
                                  </span>
                                </div>
                                {isSel && guard.allowed && nearestVols
                                  .slice()
                                  .sort((a, b) => {
                                    const isDriver = (id: string) => volunteers.some((unit) =>
                                      unit.userId === id && unit.unitRole === "RELIEF_DRIVER");
                                    return Number(isDriver(b.userId)) - Number(isDriver(a.userId));
                                  })
                                  .slice(0, 5)
                                  .map((match) => (
                                    <button
                                      key={match.userId}
                                      type="button"
                                      disabled={busy}
                                      onClick={(e) => { e.stopPropagation(); void handleAssign(match); }}
                                      className="mt-1.5 w-full rounded-lg bg-amber-400/85 py-1 text-[10.5px] font-medium text-slate-950 hover:bg-amber-300"
                                    >
                                      Assign Runner ({match.name})
                                    </button>
                                  ))}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="fp-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                    {broadcasts.length === 0 ? (
                      <p className="py-8 text-center text-xs font-light text-white/50">
                        No advisories in your jurisdiction.
                      </p>
                    ) : (
                      broadcasts.map((br) => (
                        <div key={br.alertId} className="fp-subcard rounded-2xl p-3">
                          <div className="flex items-center justify-between text-[10px] text-amber-200/80">
                            <span>{br.senderTier} Broadcast</span>
                            <span>{br.severity}</span>
                          </div>
                          <p className="mt-1 text-xs font-light text-white/90">{br.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* LOWER ROW: CARD 3 (Night Shelters & Bed Capacity) + CARD 4 (Ongoing & Completed Services) */}
            <div className="grid h-[172px] shrink-0 grid-cols-2 gap-4 xl:h-[184px]">
              {/* CARD 3: NIGHT SHELTERS & MEDICAL AID CAPACITY (Scalable city-wide bed saturation view) */}
              <div className="fp-glass pointer-events-auto flex min-h-0 flex-col overflow-hidden rounded-[22px] p-3.5">
                <div className="flex shrink-0 items-start justify-between">
                  <div>
                    <p className="text-[11px] font-normal text-white/60">
                      Night Shelters & Bed Capacity
                    </p>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="text-2xl leading-none font-light tracking-tight text-white">
                        {totalOpenBeds.toLocaleString()}
                      </span>
                      <span className="text-[11px] font-light text-white/50">
                        open ({bedReadyPct}%) · {totalBlankets} blankets
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSheltersModal(true)}
                    title="Expand All Night Shelters & 24×7 Clinics"
                    className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.06] text-[11px] text-white/75 hover:bg-white/15 hover:text-white"
                  >
                    ↗
                  </button>
                </div>

                <div className="fp-scroll mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto">
                  {sortedShelters.map((s) => {
                    const freeRatio = s.bedsTotal ? s.bedsOpen / s.bedsTotal : 0;
                    const barColor =
                      freeRatio <= 0.15
                        ? "bg-[#ff3b30]"
                        : freeRatio <= 0.4
                          ? "bg-[#ffcc00]"
                          : "bg-[#34c759]";
                    return (
                      <div
                        key={s.shelterId}
                        onClick={() => setFocusCoords({ lat: s.lat, lon: s.lon, zoom: 13.5 })}
                        className="fp-subcard flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-[11px] hover:bg-white/[0.08]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-normal text-white/95">{s.name}</span>
                          {s.hasMedicalAid && (
                            <span className="shrink-0 rounded bg-red-500/20 px-1 text-[9px] text-red-200">
                              H+
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-white/10">
                            <div
                              style={{ width: `${Math.max(8, Math.round(freeRatio * 100))}%` }}
                              className={`h-full rounded-full ${barColor}`}
                            />
                          </div>
                          <span className="w-12 text-right font-light text-white/80">
                            {s.bedsOpen}/{s.bedsTotal}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* CARD 4: ONGOING & COMPLETED SERVICES (Drivers + Shelter Handoffs + Resolved) */}
              <div className="fp-glass pointer-events-auto flex min-h-0 flex-col overflow-hidden rounded-[22px] p-3.5">
                <div className="flex shrink-0 items-start justify-between">
                  <div>
                    <p className="text-[11px] font-normal text-white/60">
                      Ongoing & Completed Services
                    </p>
                    <div className="mt-0.5 flex items-baseline gap-2.5">
                      <span className="text-2xl leading-none font-light tracking-tight text-white">
                        {ongoingCount}
                        <span className="text-sm font-light text-white/55"> active</span>
                      </span>
                      <span className="text-[11px] font-light text-white/50">
                        · {completedCount} completed · {totalOpenBeds} beds ({totalBlankets} blankets)
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowServicesModal(true)}
                    title="Expand Full Ongoing & Completed Operations Log"
                    className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.06] text-[11px] text-white/75 hover:bg-white/15 hover:text-white"
                  >
                    ↗
                  </button>
                </div>

                <div className="fp-scroll mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto">
                  {serviceOps.length === 0 ? (
                    <p className="py-4 text-center text-[11px] font-light text-white/45">
                      No active driver runs or shelter deliveries yet.
                    </p>
                  ) : (
                    serviceOps.map((inc) => {
                      const nextStatus = canConfirmCampHandoff(inc) ? nextCampStatus[inc.campStatus] : undefined;
                      const isDone = inc.status === "RESOLVED";
                      const route = demoRoutes.find((track) => track.incidentId === inc.incidentId);
                      return (
                        <div
                          key={inc.incidentId}
                          onClick={() => setShowServicesModal(true)}
                          className="fp-subcard flex cursor-pointer items-center justify-between rounded-xl px-3 py-1.5 text-[11px] hover:bg-white/[0.08]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-normal text-white/95">
                              {inc.assignedVolunteer
                                ? `${inc.assignedVolunteer.name} → ${inc.reporterName}`
                                : `${inc.targetShelterName ?? "Shelter"} ← ${inc.reporterName}`}
                            </p>
                            <p className="truncate text-[10px] font-light text-white/50">
                              {inc.zoneName} · {inc.reliefItems?.join(", ") || inc.triage.dispatchType}
                            </p>
                            {route && <p className="text-[10px] text-sky-200">{routeProgressLabel(route, !DEMO_AUTH)}</p>}
                          </div>

                          {nextStatus ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={(event) => {
                                event.stopPropagation();
                                handleCampStatus(inc.incidentId, nextStatus);
                              }}
                              className="ml-2 shrink-0 rounded-md bg-white/10 px-2 py-1 text-[10px] text-white/80 hover:bg-white/20"
                            >
                              {nextStatus === "PREPARING" ? "Start preparation" :
                                nextStatus === "HANDED_OVER" ? "Confirm handoff" : "Confirm arrival"}
                            </button>
                          ) : (
                            <span
                              className={`ml-2 shrink-0 rounded-md px-2 py-0.5 text-[9.5px] font-normal ${
                                isDone
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-white/[0.07] text-white/70"
                              }`}
                            >
                              {isDone ? "Completed" : inc.campStatus !== "NONE" ? inc.campStatus : inc.status}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL 1: EXPANDED THERMAL DROP TREE */}
      {showTreeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#030a17]/75 p-6 backdrop-blur-md"
          onClick={() => setShowTreeModal(false)}
        >
          <div
            className="fp-glass-dock w-full max-w-5xl rounded-[24px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between pb-2.5">
              <div>
                <h3 className="text-base font-light text-white">Patna Ward Thermal Drop Tree</h3>
                <p className="text-xs font-light text-white/55">
                  Sorted by steepest 6-hour temperature plunge · Open-Meteo 35-pt live weather
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTreeModal(false)}
                className="rounded-xl bg-white/[0.08] px-3 py-1 text-xs text-white/80 hover:bg-white/15"
              >
                Close
              </button>
            </div>
            <div className="overflow-x-auto">
              <ThermalDropTree
                zones={zones}
                shelters={shelters}
                adminUser={adminUser}
                onFocusZone={(z) => {
                  setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 });
                  setShowTreeModal(false);
                }}
                onTriggerCheckin={handleTriggerCheckin}
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: REFINED ONGOING & COMPLETED SERVICES SPLIT CONSOLE */}
      {showServicesModal && (
        <ServicesLogModal
          incidents={serviceOps}
          canMarkCompleted={(incident) => canAssignIncident(incident).allowed}
          busy={busy}
          onClose={() => setShowServicesModal(false)}
          onLocateIncident={(inc) => {
            selectIncident(inc);
            setShowServicesModal(false);
          }}
          onMarkCompleted={handleResolveIncident}
        />
      )}

      {/* MODAL 3: ACTION-TIERED PROACTIVE OUTREACH & FAMILY ESCALATION */}
      {showCheckinsModal && !campDesk && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#030a17]/75 p-6 backdrop-blur-md"
          onClick={() => setShowCheckinsModal(false)}
        >
          <div
            className="fp-glass-dock flex max-h-[80vh] w-full max-w-3xl flex-col rounded-[24px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex shrink-0 items-center justify-between">
              <div>
                <h3 className="text-base font-light text-white">
                  Proactive Cold-Snap Outreach (Opt-In + Trusted Contact Tier)
                </h3>
                <p className="text-xs font-light text-white/55">
                  {trustedContactAlerted} check-ins pending · {needRunnerCount} runner requests
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckinsModal(false)}
                className="rounded-xl bg-white/[0.08] px-3 py-1 text-xs text-white/80 hover:bg-white/15"
              >
                Close
              </button>
            </div>

            <div className="fp-scroll min-h-0 flex-1 space-y-2 overflow-y-auto">
              {checkins.map((ci) => {
                const zName = zones.find((z) => z.zoneId === ci.zoneId)?.name ?? ci.zoneId;
                return (
                  <div key={ci.checkinId} className="fp-subcard rounded-2xl p-3.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-white">
                          {ci.userName} · {zName}
                        </p>
                        <p className="mt-1 text-xs font-light text-white/65">{ci.englishScript}</p>
                      </div>
                      <div className="ml-3 flex shrink-0 items-center gap-2">
                        <span className="rounded-lg bg-white/[0.08] px-2.5 py-1 text-[11px] text-white/80">
                          {ci.status === "PENDING"
                            ? "Family Alerted"
                            : ci.status === "NEED_RUNNER"
                              ? "Runner Requested"
                              : "Confirmed OK"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            LIVE_ENDPOINTS.voice
                              ? speakRemoteBrief(
                                  () => api.voice.checkin(ci.checkinId, "en"),
                                  ci.englishScript,
                                  "en"
                                )
                              : speakBrief(ci.englishScript, "en", ci.audioUrl)
                          }
                          className="rounded-lg bg-sky-400/20 px-2.5 py-1 text-[11px] text-sky-100 hover:bg-sky-400/35"
                        >
                          ▶ English
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            LIVE_ENDPOINTS.voice
                              ? speakRemoteBrief(
                                  () => api.voice.checkin(ci.checkinId, "hi"),
                                  ci.hindiScript,
                                  "hi"
                                )
                              : speakBrief(ci.hindiScript, "hi", ci.audioUrl)
                          }
                          className="rounded-lg bg-amber-400/20 px-2.5 py-1 text-[11px] text-amber-100 hover:bg-amber-400/35"
                        >
                          ▶ Hindi
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3B: NIGHT SHELTERS & 24×7 CLINICS RESOURCE GRID */}
      {showSheltersModal && (
        <ShelterCapacityModal
          shelters={scopedShelters}
          zones={zones}
          onClose={() => setShowSheltersModal(false)}
          onLocateShelter={(s) => {
            setFocusCoords({ lat: s.lat, lon: s.lon, zoom: 13.8 });
            setShowSheltersModal(false);
          }}
        />
      )}

      {/* MODAL 4: COLD-SNAP SIMULATOR & BROADCAST */}
      {showSimModal && !campDesk && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#030a17]/75 p-6 backdrop-blur-md"
          onClick={() => setShowSimModal(false)}
        >
          <div
            className="fp-glass-dock w-full max-w-lg rounded-[24px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between pb-2">
              <h3 className="text-base font-light text-white">Cold-Snap Simulator & Broadcast</h3>
              <button
                type="button"
                onClick={() => setShowSimModal(false)}
                className="rounded-xl bg-white/[0.08] px-3 py-1 text-xs text-white/80 hover:bg-white/15"
              >
                Close
              </button>
            </div>

            <div className="space-y-4">
              <div className="fp-subcard rounded-2xl p-4">
                <p className="text-xs font-normal text-red-300">
                  Simulate -11.4°C Cold-Snap Plunge & Dense Fog
                </p>
                <div className="mt-2.5 flex gap-2">
                  <select
                    value={simZoneId}
                    onChange={(e) => setSimZoneId(e.target.value)}
                    className="flex-1 rounded-xl bg-[#08182d] px-3 py-2 text-xs text-white outline-none"
                  >
                    {zones.map((z) => (
                      <option key={z.zoneId} value={z.zoneId}>
                        {z.wardCode} · {z.name} ({z.tempC}°C)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || adminUser.adminTier !== "HQ" || !zones.some((zone) => zone.zoneId === simZoneId)}
                    onClick={handleSimulateColdSnap}
                    className="rounded-xl bg-red-500 px-4 py-2 text-xs font-medium text-white hover:bg-red-400 disabled:opacity-40"
                  >
                    Trigger Plunge
                  </button>
                </div>
                {adminUser.adminTier === "HQ" && (
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                    <div>
                      <p className="text-[11px] font-medium text-sky-200">Time-Paced Scenario Runner</p>
                      <p className="text-[10px] text-white/55">
                        {DEMO_AUTH
                          ? "Triggers cold snap, SOS & outreach beats every 3–8s."
                          : "Staggers 4 live AWS events over 23s (Zero idle loop)."}
                      </p>
                    </div>
                    {seqState.running ? (
                      <button
                        type="button"
                        onClick={stopScenarioSequence}
                        className="shrink-0 rounded-xl bg-red-500/25 px-3 py-1.5 text-[11px] font-medium text-red-100 hover:bg-red-500/35"
                      >
                        Stop ({seqState.step}/{seqState.total})
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleStartScenarioSequence}
                        className="shrink-0 rounded-xl bg-sky-500/25 px-3 py-1.5 text-[11px] font-medium text-sky-100 hover:bg-sky-500/35 disabled:opacity-40"
                      >
                        {DEMO_AUTH ? "Restart Timeline" : "Run Live Sequence"}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <form onSubmit={handleSendAdvisory} className="fp-subcard rounded-2xl p-4">
                <p className="text-xs font-normal text-amber-200">
                  Send Broadcast Banner to Citizen PWA
                </p>
                <div className="mt-2.5 flex gap-2">
                  <select
                    value={advSeverity}
                    onChange={(e) => setAdvSeverity(e.target.value as "INFO" | "WARNING" | "CRITICAL")}
                    className="rounded-xl bg-[#08182d] px-2.5 py-2 text-xs text-white outline-none"
                  >
                    <option value="INFO">Info</option>
                    <option value="WARNING">Warning</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                  <input
                    value={advMessage}
                    onChange={(e) => setAdvMessage(e.target.value)}
                    placeholder="e.g. Dense fog & sharp plunge in North Patna — stay indoors"
                    className="flex-1 rounded-xl bg-[#08182d] px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !advMessage.trim() || adminUser.adminTier === "CAMP"}
                  className="mt-3 w-full rounded-xl bg-amber-400/20 py-2 text-xs font-medium text-amber-200 hover:bg-amber-400/30 disabled:opacity-40"
                >
                  Broadcast Advisory
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
