"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import DelhiTacticalMap from "@/components/DelhiTacticalMap";
import DotMatrixChart from "@/components/DotMatrixChart";
import ThermalDropTree from "@/components/ThermalDropTree";
import { api, DEMO_AUTH, loadStoredUser } from "@/lib/apiClient";
import SignOutButton from "@/components/SignOutButton";
import type { WeatherGridPoint } from "@/lib/weatherApi";
import { connectRealtime } from "@/lib/wsClient";
import {
  isInJurisdiction,
  type AdminTier,
  type BroadcastAlert,
  type CampStatus,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type NearestVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

type RailTab = "OVERVIEW" | "THERMAL" | "INCIDENTS" | "FLEET" | "CAMPS";

export default function AdminCommandCenterPage() {
  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [weatherGrid, setWeatherGrid] = useState<WeatherGridPoint[]>([]);
  const [weatherSource, setWeatherSource] = useState<string>("open-meteo-35pt");
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [volunteers, setVolunteers] = useState<MapVolunteer[]>([]);
  const [members, setMembers] = useState<MapMemberPin[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastAlert[]>([]);

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [nearestVols, setNearestVols] = useState<NearestVolunteer[]>([]);
  const [nearestShelters, setNearestShelters] = useState<Shelter[]>([]);
  const [focusCoords, setFocusCoords] = useState<{ lat: number; lon: number; zoom: number } | null>(null);

  const [railTab, setRailTab] = useState<RailTab>("OVERVIEW");
  const [showHeatmap, setShowHeatmap] = useState<boolean>(true);
  const [showTreeModal, setShowTreeModal] = useState<boolean>(false);
  const [showSimModal, setShowSimModal] = useState<boolean>(false);

  const [simZoneId, setSimZoneId] = useState<string>("zone_jahangirpuri");
  const [advMessage, setAdvMessage] = useState<string>("");
  const [advSeverity, setAdvSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">("WARNING");
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const refreshAll = useCallback(async () => {
    const [gridRes, sList, vList, mList, incList, brList] = await Promise.all([
      api.zones.liveGrid(),
      api.shelters.list(),
      api.volunteers.list(),
      api.members.list(),
      api.incidents.list("ACTIVE"),
      api.broadcasts.list(),
    ]);
    setZones(gridRes.zones);
    setWeatherGrid(gridRes.gridPoints);
    setWeatherSource(gridRes.source);
    setShelters(sList);
    setVolunteers(vList);
    setMembers(mList);
    setIncidents(incList);
    setBroadcasts(brList);

    if (selectedIncidentId) {
      const stillExists = incList.some((i) => i.incidentId === selectedIncidentId);
      if (stillExists) {
        const near = await api.incidents.nearest(selectedIncidentId);
        setNearestVols(near.volunteers);
        setNearestShelters(near.shelters);
      } else {
        setSelectedIncidentId(null);
      }
    } else if (incList.length > 0) {
      const first = incList[0];
      setSelectedIncidentId(first.incidentId);
      const near = await api.incidents.nearest(first.incidentId);
      setNearestVols(near.volunteers);
      setNearestShelters(near.shelters);
    }
  }, [selectedIncidentId]);

  useEffect(() => {
    (async () => {
      const stored = loadStoredUser();
      if (stored?.role !== "admin") return;
      setAdminUser(stored);
      await refreshAll();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!adminUser) return;
    return connectRealtime(
      { userId: adminUser.userId, role: "admin" },
      (ev) => {
        if (ev.event === "SOS_CREATED") {
          setActionMsg("Live SOS beacon received on Delhi grid.");
        }
        refreshAll();
      },
      refreshAll
    );
  }, [adminUser, refreshAll]);

  const selectIncident = useCallback(async (inc: Incident) => {
    setSelectedIncidentId(inc.incidentId);
    setFocusCoords({ lat: inc.lat, lon: inc.lon, zoom: 13.3 });
    const near = await api.incidents.nearest(inc.incidentId);
    setNearestVols(near.volunteers);
    setNearestShelters(near.shelters);
  }, []);

  const switchScope = async (tier: AdminTier, scopeId: string | null) => {
    if (!DEMO_AUTH || !adminUser?.isJudgeDemo) return;
    const auth = await api.auth.judgeLogin("admin", tier, scopeId);
    setAdminUser(auth.user);
    if (tier === "WARD" && scopeId) {
      const z = zones.find((x) => x.zoneId === scopeId);
      if (z) setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 });
    } else if (tier === "CAMP" && scopeId) {
      const s = shelters.find((x) => x.shelterId === scopeId);
      if (s) setFocusCoords({ lat: s.lat, lon: s.lon, zoom: 13.4 });
    } else {
      setFocusCoords({ lat: 28.645, lon: 77.2, zoom: 11.2 });
    }
    setActionMsg(`Authority switched to ${tier}${scopeId ? ` (${scopeId})` : " (All NCT Delhi)"}`);
  };

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.incidentId === selectedIncidentId) ?? null,
    [incidents, selectedIncidentId]
  );

  // Strict Subsidiarity Guards
  const canAssignIncident = useCallback(
    (inc: Incident): { allowed: boolean; reason: string } => {
      if (!adminUser) return { allowed: false, reason: "Loading..." };
      if (adminUser.adminTier === "CAMP") {
        return {
          allowed: false,
          reason: "Camp Desk manages shelter bed & blanket handoffs only; Ward Officer assigns street responders.",
        };
      }
      if (adminUser.adminTier === "HQ") {
        if (inc.hqBackupRequested) {
          return { allowed: true, reason: "Cross-ward HQ backup requested — dispatch authorized." };
        }
        return {
          allowed: false,
          reason: "Subsidiarity lock: Ward Officer owns local dispatch until HQ Backup is requested.",
        };
      }
      if (inc.zoneId !== adminUser.scopeId) {
        return { allowed: false, reason: "Outside your ward jurisdiction." };
      }
      return { allowed: true, reason: "Authorized for ward-level dispatch." };
    },
    [adminUser]
  );

  const canConfirmCampHandoff = useCallback(
    (inc: Incident): boolean => {
      if (!adminUser || adminUser.adminTier !== "CAMP") return false;
      return inc.targetShelterId === adminUser.scopeId;
    },
    [adminUser]
  );

  const handleAssign = async (vol: NearestVolunteer) => {
    if (!selectedIncident) return;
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
      setActionMsg(`Dispatched ${vol.name} (${vol.distanceM}m) to ${selectedIncident.reporterName}.`);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  const handleRequestBackup = async () => {
    if (!selectedIncident) return;
    setBusy(true);
    try {
      await api.incidents.requestBackup(
        selectedIncident.incidentId,
        `Ward ${selectedIncident.zoneName} requested cross-ward HQ backup`
      );
      setActionMsg(`Escalated ${selectedIncident.incidentId} to HQ Command.`);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  const handleCampStatus = async (incidentId: string, campStatus: CampStatus) => {
    setBusy(true);
    try {
      await api.incidents.updateCampStatus(incidentId, { campStatus });
      setActionMsg(`Updated shelter handoff ${incidentId} -> ${campStatus}.`);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerCheckin = async (zoneId: string) => {
    setBusy(true);
    try {
      const res = await api.checkins.trigger(zoneId);
      setActionMsg(`Created ${res.triggeredCount} senior check-in(s).`);
      await refreshAll();
    } catch (error) {
      setActionMsg(error instanceof Error ? error.message : "Unable to complete the weather action.");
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
      setActionMsg(
        `Simulated -11.4°C plunge in ${target?.name ?? simZoneId} (${res.triggeredCheckins.length} senior check-ins created).`
      );
      setShowSimModal(false);
      await refreshAll();
    } catch (error) {
      setActionMsg(error instanceof Error ? error.message : "Unable to complete the weather action.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetSimulation = async () => {
    setBusy(true);
    try {
      await api.simulator.reset();
      setFocusCoords({ lat: 28.645, lon: 77.2, zoom: 11.2 });
      setActionMsg("Simulation reset; live Open-Meteo 35-pt grid restored.");
      await refreshAll();
    } catch (error) {
      setActionMsg(error instanceof Error ? error.message : "Unable to complete the weather action.");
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
      setActionMsg("Advisory published.");
      setShowSimModal(false);
      await refreshAll();
    } catch (error) {
      setActionMsg(error instanceof Error ? error.message : "Unable to complete the weather action.");
    } finally {
      setBusy(false);
    }
  };

  const sortedZones = useMemo(
    () => [...zones].sort((a, b) => a.deltaT6h - b.deltaT6h),
    [zones]
  );

  const scopedIncidents = useMemo(() => {
    if (!adminUser) return incidents;
    return incidents.filter((inc) =>
      isInJurisdiction(
        { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
        adminUser
      )
    );
  }, [incidents, adminUser]);

  const scopedDrivers = useMemo(
    () =>
      volunteers
        .filter((v) => v.unitRole === "RELIEF_DRIVER")
        .sort((a, b) => Number(b.available) - Number(a.available)),
    [volunteers]
  );

  const campOrders = useMemo(
    () => incidents.filter((i) => i.targetShelterId || i.campStatus !== "NONE"),
    [incidents]
  );

  const criticalCount = zones.filter((z) => z.riskLevel === "CRITICAL").length;
  const openBedsTotal = shelters.reduce((acc, s) => acc + s.bedsOpen, 0);
  const openBlanketsTotal = shelters.reduce((acc, s) => acc + s.blanketsOpen, 0);
  const driversAvailable = scopedDrivers.filter((d) => d.available).length;
  const hasSim = zones.some((z) => z.isSimulated);

  if (!adminUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0d10] font-mono text-xs text-zinc-400">
        INITIALIZING FROSTPULSE OPERATIONS CENTER...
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

  const coldestZone = sortedZones[0];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0b0d10] text-zinc-200 select-none">
      {/* Left Vertical Operations Icon Rail (Image 2 style) */}
      <aside className="flex w-14 shrink-0 flex-col items-center justify-between border-r border-white/[0.07] bg-[#0e1116] py-3">
        <div className="flex flex-col items-center gap-3">
          <div
            title="FrostPulse Operations Command"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/15 font-mono text-xs font-bold text-emerald-400"
          >
            FP
          </div>

          <div className="my-1 h-px w-7 bg-white/10" />

          {(
            [
              { id: "OVERVIEW", label: "Operations Bento Overview", icon: "M3 3h7v7H3V3zm11 0h7v7h-7V3zM3 14h7v7H3v-7zm11 0h7v7h-7v-7z" },
              { id: "THERMAL", label: "Ward Thermal Drop Tree", icon: "M12 2v10m0 0a3 3 0 100 6 3 3 0 000-6zm-7 2h3m8 0h3" },
              { id: "INCIDENTS", label: "Active Incidents & Escalations", icon: "M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" },
              { id: "FLEET", label: "Relief Drivers & Units", icon: "M3 7h11v8H3V7zm11 2h4l3 3v3h-7V9zM7 17a2 2 0 110-4 2 2 0 010 4zm10 0a2 2 0 110-4 2 2 0 010 4z" },
              { id: "CAMPS", label: "Night Shelters & Camp Desk", icon: "M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6" },
            ] as const
          ).map((item) => {
            const active = railTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => {
                  setRailTab(item.id);
                  if (item.id === "THERMAL") setShowTreeModal(true);
                }}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border transition ${
                  active
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-transparent text-zinc-500 hover:border-white/10 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                </svg>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <Link
            href="/app"
            title="Open Citizen / Responder PWA (/app)"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] font-mono text-[10px] text-zinc-300 hover:border-white/25 hover:text-white"
          >
            PWA
          </Link>
          <SignOutButton />
        </div>
      </aside>

      {/* Main Operations Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Command Bar (Image 2 & 3 KPI + Scope Strip) */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#0e1116] px-4">
          <div className="flex items-center gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-wide text-zinc-100">
                  FROSTPULSE CONTROL CENTER
                </h1>
                <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-zinc-400">
                  NCT DELHI
                </span>
              </div>
              <p className="font-mono text-[10px] text-zinc-500">
                {actionMsg ?? "Subsidiarity Active · Live Multi-Tab Broadcast Sync"}
              </p>
            </div>

            {/* Jurisdiction Scope Switcher */}
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#14181f] px-2.5 py-1">
              <span className="font-mono text-[10px] text-zinc-500">SCOPE</span>
              <select
                disabled={!DEMO_AUTH || !adminUser.isJudgeDemo}
                value={currentScopeValue}
                onChange={(e) => handleScopeSelect(e.target.value)}
                className="bg-transparent font-mono text-[11px] font-medium text-amber-300 outline-none"
              >
                <option value="HQ" className="bg-[#12151a] text-zinc-100">
                  HQ // ALL DELHI (OVERSIGHT & BACKUP)
                </option>
                {zones.map((z) => (
                  <option key={z.zoneId} value={`WARD:${z.zoneId}`} className="bg-[#12151a] text-zinc-100">
                    WARD // {z.wardCode} {z.name.toUpperCase()} ({z.tempC}°C)
                  </option>
                ))}
                {shelters.slice(0, 12).map((s) => (
                  <option key={s.shelterId} value={`CAMP:${s.shelterId}`} className="bg-[#12151a] text-zinc-100">
                    CAMP // {s.name} ({s.bedsOpen} beds)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Inline Live KPI Strip */}
          <div className="hidden items-center gap-6 lg:flex">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10px] text-zinc-500">ACTIVE SOS</span>
              <span className="font-mono text-base font-semibold text-red-400">
                {scopedIncidents.length}
              </span>
            </div>
            <div className="h-5 w-px bg-white/10" />
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10px] text-zinc-500">CRITICAL WARDS</span>
              <span className="font-mono text-base font-semibold text-amber-400">
                {criticalCount}
              </span>
            </div>
            <div className="h-5 w-px bg-white/10" />
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10px] text-zinc-500">DRIVERS</span>
              <span className="font-mono text-base font-semibold text-emerald-400">
                {driversAvailable}/{scopedDrivers.length}
              </span>
            </div>
            <div className="h-5 w-px bg-white/10" />
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10px] text-zinc-500">BEDS / BLANKETS</span>
              <span className="font-mono text-base font-semibold text-zinc-100">
                {openBedsTotal}
                <span className="text-xs text-zinc-500"> / {openBlanketsTotal}</span>
              </span>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2">
            {hasSim && (
              <button
                type="button"
                disabled={busy}
                onClick={handleResetSimulation}
                className="rounded-md border border-zinc-600/50 bg-zinc-800 px-2.5 py-1.5 font-mono text-[10px] text-zinc-200 hover:bg-zinc-700"
              >
                Reset Live Weather
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSimModal(true)}
              className="rounded-md border border-white/15 bg-[#171b22] px-3 py-1.5 font-mono text-[10px] font-medium text-zinc-100 hover:border-emerald-500/40 hover:bg-emerald-500/10"
            >
              + Cold-Snap Sim / Advisory
            </button>
          </div>
        </header>

        {/* Main 3-Column Operations Bento Workspace */}
        <main className="grid min-h-0 flex-1 grid-cols-12 gap-2.5 p-2.5">
          {/* LEFT BENTO COLUMN: Ward Thermal Drop + 2x2 Fleet/Camp Unit Cards */}
          <section className="col-span-3 flex min-h-0 flex-col gap-2.5">
            {/* Ward Thermal Drop Ranking + Sparkline (Image 3 top-left style) */}
            <div className="fp-bento flex min-h-0 flex-1 flex-col rounded-xl p-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                    Ward Thermal Drop
                  </span>
                  {coldestZone && (
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-xl font-semibold text-zinc-100">
                        {coldestZone.tempC}°C
                      </span>
                      <span className="font-mono text-[11px] font-medium text-red-400">
                        {coldestZone.deltaT6h}°C · {coldestZone.name}
                      </span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowTreeModal(true)}
                  title="Expand Bézier Thermal Drop Tree"
                  className="rounded border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[9px] text-zinc-300 hover:bg-white/10"
                >
                  TREE ⤢
                </button>
              </div>

              {coldestZone && (
                <div className="mt-2 rounded-lg border border-white/[0.06] bg-[#0b0d10]/70 p-2">
                  <DotMatrixChart
                    values={coldestZone.tempHistory6h}
                    accent={coldestZone.riskLevel === "CRITICAL" ? "red" : "gold"}
                  />
                </div>
              )}

              <div className="fp-scroll mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {sortedZones.map((z) => {
                  const inScope =
                    adminUser.adminTier === "CAMP"
                      ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                      : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
                  const canCheckin =
                    adminUser.adminTier === "HQ" ||
                    (adminUser.adminTier === "WARD" && adminUser.scopeId === z.zoneId);

                  return (
                    <div
                      key={z.zoneId}
                      onClick={() =>
                        inScope && setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 })
                      }
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 transition ${
                        !inScope
                          ? "border-white/[0.04] bg-white/[0.01] opacity-35"
                          : z.riskLevel === "CRITICAL"
                            ? "cursor-pointer border-red-500/30 bg-red-500/[0.07] hover:bg-red-500/[0.12]"
                            : "cursor-pointer border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-zinc-500">{z.wardCode}</span>
                          <span className="truncate text-xs font-medium text-zinc-200">{z.name}</span>
                        </div>
                        <p className="font-mono text-[10px] text-zinc-500">
                          Vis {z.visibilityM}m · {z.activeIncidentCount} SOS
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="text-right font-mono">
                          <div
                            className={`text-xs font-semibold ${
                              z.deltaT6h <= -10
                                ? "text-red-400"
                                : z.deltaT6h <= -5
                                  ? "text-amber-300"
                                  : "text-emerald-400"
                            }`}
                          >
                            {z.deltaT6h}°C
                          </div>
                          <div className="text-[10px] text-zinc-400">{z.tempC}°C</div>
                        </div>
                        {canCheckin && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTriggerCheckin(z.zoneId);
                            }}
                            title="Trigger senior check-in"
                            className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-zinc-300 hover:border-amber-400/40 hover:text-amber-300"
                          >
                            CHK
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2x2 Active Drivers or Relief Camps Grid (Image 3 "Bus 6023" unit cards) */}
            <div className="fp-bento shrink-0 rounded-xl p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  {railTab === "CAMPS" ? "Nearest Relief Camps" : "Active Fleet & Units"}
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {railTab === "CAMPS" ? `${shelters.length} Camps` : `${scopedDrivers.length} Units`}
                </span>
              </div>

              {railTab === "CAMPS" ? (
                <div className="grid grid-cols-2 gap-2">
                  {shelters.slice(0, 4).map((sh) => {
                    const inScope = isInJurisdiction(
                      { zoneId: sh.zoneId, shelterId: sh.shelterId },
                      adminUser
                    );
                    return (
                      <button
                        key={sh.shelterId}
                        type="button"
                        onClick={() =>
                          inScope && setFocusCoords({ lat: sh.lat, lon: sh.lon, zoom: 13.5 })
                        }
                        className={`rounded-lg border p-2 text-left transition ${
                          !inScope
                            ? "border-white/[0.04] bg-white/[0.01] opacity-35"
                            : "border-white/[0.08] bg-[#0e1116] hover:border-white/20"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="truncate text-[11px] font-medium text-zinc-100">
                            {sh.name.split(" ")[0]} {sh.name.split(" ")[1] ?? ""}
                          </span>
                          <span className="rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[8px] font-semibold text-emerald-400">
                            {sh.bedsOpen} BEDS
                          </span>
                        </div>
                        <p className="mt-1 truncate font-mono text-[9px] text-zinc-400">
                          {sh.blanketsOpen} blankets · {sh.type}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-500">
                          {sh.zoneId.replace("zone-", "").toUpperCase()}
                        </p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {scopedDrivers.slice(0, 4).map((drv) => {
                    const inScope = isInJurisdiction({ zoneId: drv.zoneId }, adminUser);
                    return (
                      <button
                        key={drv.userId}
                        type="button"
                        onClick={() =>
                          inScope && setFocusCoords({ lat: drv.lat, lon: drv.lon, zoom: 13.4 })
                        }
                        className={`rounded-lg border p-2 text-left transition ${
                          !inScope
                            ? "border-white/[0.04] bg-white/[0.01] opacity-35"
                            : "border-white/[0.08] bg-[#0e1116] hover:border-white/20"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="truncate text-[11px] font-medium text-zinc-100">
                            {drv.name.split(" ")[0]}
                          </span>
                          <span
                            className={`rounded px-1 py-0.5 font-mono text-[8px] font-semibold ${
                              drv.available
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {drv.available ? "READY" : "EN ROUTE"}
                          </span>
                        </div>
                        <p className="mt-1 truncate font-mono text-[9px] text-zinc-400">
                          {drv.vehicle ?? "Relief Van"}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[9px] text-zinc-500">
                          {drv.zoneId.replace("zone-", "").toUpperCase()}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* CENTER BENTO COLUMN: Monochrome Delhi Map + Bottom Telemetry & Camp Orders */}
          <section className="col-span-6 flex min-h-0 flex-col gap-2.5">
            {/* Framed Operations Map */}
            <div className="fp-bento min-h-0 flex-1 overflow-hidden rounded-xl p-1">
              <DelhiTacticalMap
                adminUser={adminUser}
                zones={zones}
                weatherGrid={weatherGrid}
                weatherSource={weatherSource}
                shelters={shelters}
                volunteers={volunteers}
                members={members}
                incidents={incidents}
                selectedIncidentId={selectedIncidentId}
                focusCoords={focusCoords}
                showHeatmap={showHeatmap}
                onToggleHeatmap={() => setShowHeatmap((v) => !v)}
                onSelectIncident={selectIncident}
                onSelectZone={(z) => setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 })}
              />
            </div>

            {/* Bottom Split Telemetry Strip (Image 2 bar histogram + Camp Relief Orders) */}
            <div className="grid h-[182px] shrink-0 grid-cols-12 gap-2.5">
              {/* Real-Time Zone Thermal & Load Histogram (Image 2 bottom chart) */}
              <div className="fp-bento col-span-6 flex flex-col justify-between rounded-xl p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                    Ward Thermal & Load Matrix
                  </span>
                  <span className="font-mono text-[9px] text-zinc-500">Click ward to fly</span>
                </div>

                <div className="mt-2 flex h-24 items-end justify-between gap-1.5">
                  {sortedZones.slice(0, 10).map((z) => {
                    const dropMag = Math.min(100, Math.max(18, Math.abs(z.deltaT6h) * 8));
                    const barColor =
                      z.riskLevel === "CRITICAL"
                        ? "bg-red-500/85"
                        : z.riskLevel === "WATCH"
                          ? "bg-amber-400/80"
                          : "bg-emerald-500/75";
                    return (
                      <button
                        key={z.zoneId}
                        type="button"
                        onClick={() => setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.6 })}
                        title={`${z.name}: ${z.tempC}°C (${z.deltaT6h}°C)`}
                        className="group flex flex-1 flex-col items-center gap-1"
                      >
                        <div className="flex h-20 w-full items-end justify-center rounded-sm bg-white/[0.03] px-0.5">
                          <div
                            style={{ height: `${dropMag}%` }}
                            className={`w-full rounded-t-sm transition-all group-hover:brightness-125 ${barColor}`}
                          />
                        </div>
                        <span className="font-mono text-[8px] text-zinc-500 group-hover:text-zinc-200">
                          {z.wardCode}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camp Relief Supply Handoffs */}
              <div className="fp-bento col-span-6 flex min-h-0 flex-col rounded-xl p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                    Camp Relief Orders ({adminUser.adminTier === "CAMP" ? "ACTION" : "MONITOR"})
                  </span>
                  <span className="font-mono text-[9px] text-zinc-500">{campOrders.length} Active</span>
                </div>

                <div className="fp-scroll mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {campOrders.length === 0 ? (
                    <p className="py-6 text-center font-mono text-[10px] text-zinc-500">
                      No active camp supply handoffs queued.
                    </p>
                  ) : (
                    campOrders.slice(0, 6).map((inc) => {
                      const canAct = canConfirmCampHandoff(inc);
                      const inScope = isInJurisdiction(
                        { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                        adminUser
                      );
                      return (
                        <div
                          key={inc.incidentId}
                          onClick={() => inScope && selectIncident(inc)}
                          className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 ${
                            !inScope
                              ? "border-white/[0.04] bg-white/[0.01] opacity-35"
                              : "cursor-pointer border-white/[0.07] bg-[#0e1116] hover:border-white/20"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-medium text-zinc-200">
                              {inc.targetShelterName ?? "Nearest Camp"} ← {inc.reporterName}
                            </p>
                            <p className="truncate font-mono text-[9px] text-zinc-500">
                              {inc.reliefItems?.join(", ") || "Blankets / Cot"} · {inc.campStatus}
                            </p>
                          </div>

                          {canAct ? (
                            <div className="ml-2 flex shrink-0 gap-1">
                              {(["PREPARING", "HANDED_OVER", "ARRIVED"] as CampStatus[]).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={busy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCampStatus(inc.incidentId, st);
                                  }}
                                  className={`rounded px-1.5 py-0.5 font-mono text-[8px] ${
                                    inc.campStatus === st
                                      ? "bg-emerald-500 text-black font-bold"
                                      : "bg-white/10 text-zinc-300 hover:bg-white/20"
                                  }`}
                                >
                                  {st === "HANDED_OVER" ? "HAND" : st.slice(0, 4)}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="ml-2 shrink-0 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[8px] text-zinc-400">
                              {inc.campStatus}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* RIGHT BENTO COLUMN: Warning Feed + Bedrock Triage & Dispatch (Image 3 Warning Panel) */}
          <section className="col-span-3 flex min-h-0 flex-col gap-2.5">
            {/* Warning / Active Requests Queue */}
            <div className="fp-bento flex max-h-[42%] min-h-[200px] flex-col rounded-xl border-red-500/20 bg-gradient-to-b from-red-950/20 to-[#111419] p-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-red-300">
                    Warnings & Active SOS ({scopedIncidents.length})
                  </span>
                </div>
                <span className="font-mono text-[9px] text-zinc-500">{broadcasts.length} Advisories</span>
              </div>

              <div className="fp-scroll mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {incidents.map((inc) => {
                  const inScope = isInJurisdiction(
                    { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                    adminUser
                  );
                  const active = inc.incidentId === selectedIncidentId;
                  return (
                    <button
                      key={inc.incidentId}
                      type="button"
                      disabled={!inScope}
                      onClick={() => selectIncident(inc)}
                      className={`w-full rounded-lg border p-2 text-left transition ${
                        !inScope
                          ? "border-white/[0.04] bg-white/[0.01] opacity-30"
                          : active
                            ? "border-red-500/50 bg-red-500/15"
                            : "border-white/[0.07] bg-[#0e1116] hover:border-white/20"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[8px] font-bold ${
                              inc.type === "UNHOUSED"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {inc.type}
                          </span>
                          <span className="truncate text-xs font-medium text-zinc-100">
                            {inc.reporterName}
                          </span>
                        </div>
                        <span className="font-mono text-[9px] text-zinc-400">
                          {inc.triage.severityScore}/10
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between font-mono text-[9px] text-zinc-500">
                        <span>{inc.zoneName}</span>
                        <span className={inc.hqBackupRequested ? "text-amber-300" : ""}>
                          {inc.hqBackupRequested ? "HQ BACKUP REQ" : inc.status}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Incident Bedrock Triage & Nearest Responder Dispatch */}
            <div className="fp-bento flex min-h-0 flex-1 flex-col rounded-xl p-3">
              {selectedIncident ? (
                <>
                  <div className="flex items-start justify-between gap-2 border-b border-white/[0.07] pb-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[9px] text-zinc-500">
                        {selectedIncident.incidentId} · {selectedIncident.zoneName}
                      </span>
                      <h2 className="truncate text-sm font-semibold text-zinc-100">
                        {selectedIncident.reporterName}
                      </h2>
                    </div>
                    <span className="shrink-0 rounded border border-red-500/30 bg-red-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-300">
                      SEV {selectedIncident.triage.severityScore}/10
                    </span>
                  </div>

                  {/* Bedrock Triage Box */}
                  <div className="mt-2 rounded-lg border border-white/[0.07] bg-[#0e1116] p-2.5">
                    <div className="flex items-center justify-between font-mono text-[9px] text-emerald-400">
                      <span>BEDROCK TRIAGE · {selectedIncident.triage.dispatchType}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-300">
                      {selectedIncident.triage.rationale}
                    </p>
                    <ul className="mt-1.5 space-y-0.5 font-mono text-[9px] text-zinc-400">
                      {selectedIncident.triage.checklist.slice(0, 3).map((step, i) => (
                        <li key={i}>• {step}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Subsidiarity Rule Notice */}
                  {(() => {
                    const guard = canAssignIncident(selectedIncident);
                    return (
                      <div className="mt-2 flex flex-col gap-2">
                        <div
                          className={`rounded-md border px-2.5 py-1.5 font-mono text-[10px] ${
                            guard.allowed
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-amber-500/25 bg-amber-500/[0.07] text-amber-300"
                          }`}
                        >
                          {guard.reason}
                        </div>

                        {adminUser.adminTier === "WARD" &&
                          selectedIncident.zoneId === adminUser.scopeId &&
                          !selectedIncident.hqBackupRequested && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={handleRequestBackup}
                              className="w-full rounded-lg border border-amber-500/35 bg-amber-500/10 py-1.5 font-mono text-[10px] font-medium text-amber-300 hover:bg-amber-500/20"
                            >
                              Request Cross-Ward HQ Backup
                            </button>
                          )}
                      </div>
                    );
                  })()}

                  {/* Nearest Responders List */}
                  <div className="mt-2.5 flex min-h-0 flex-1 flex-col">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-500">
                      Nearest Volunteers & Drivers
                    </span>
                    <div className="fp-scroll mt-1.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                      {nearestVols.map((vol) => {
                        const guard = canAssignIncident(selectedIncident);
                        return (
                          <div
                            key={vol.userId}
                            className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#0e1116] px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-zinc-200">{vol.name}</p>
                              <p className="truncate font-mono text-[9px] text-zinc-500">
                                {vol.distanceM}m ({vol.etaMin}m ETA) · {vol.ringRadius}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy || !guard.allowed}
                              onClick={() => handleAssign(vol)}
                              className={`ml-2 shrink-0 rounded px-2.5 py-1 font-mono text-[9px] font-semibold transition ${
                                guard.allowed
                                  ? "bg-emerald-500 text-black hover:bg-emerald-400"
                                  : "cursor-not-allowed bg-white/5 text-zinc-600"
                              }`}
                            >
                              DISPATCH
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center font-mono text-xs text-zinc-500">
                  Select an active SOS beacon or warning to inspect dispatch options.
                </div>
              )}
            </div>
          </section>
        </main>
      </div>

      {/* Modal: Expanded Bézier Thermal Drop Tree */}
      {showTreeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          onClick={() => setShowTreeModal(false)}
        >
          <div
            className="fp-bento w-full max-w-4xl rounded-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  NCT DELHI THERMAL DROP TREE (STEEPEST DROP TOP)
                </h3>
                <p className="font-mono text-[10px] text-zinc-400">
                  Sorted by 6-hour ΔT across all 10 municipal clusters · Open-Meteo 35-pt IDW
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTreeModal(false)}
                className="rounded-md border border-white/10 px-2.5 py-1 font-mono text-xs text-zinc-300 hover:bg-white/10"
              >
                ESC / CLOSE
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

      {/* Modal: Cold-Snap Simulator & City Advisory Broadcast */}
      {showSimModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          onClick={() => setShowSimModal(false)}
        >
          <div
            className="fp-bento w-full max-w-lg rounded-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-2.5">
              <h3 className="text-sm font-semibold text-zinc-100">
                COLD-SNAP SIMULATOR & BROADCAST ADVISORY
              </h3>
              <button
                type="button"
                onClick={() => setShowSimModal(false)}
                className="rounded-md border border-white/10 px-2.5 py-1 font-mono text-xs text-zinc-300 hover:bg-white/10"
              >
                CLOSE
              </button>
            </div>

            <div className="space-y-4">
              {/* Simulator Block */}
              <div className="rounded-xl border border-white/10 bg-[#0b0d10] p-3.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-red-400">
                  Demo Cold-Snap Plunge (-11.4°C + 120m Dense Fog)
                </span>
                <div className="mt-2 flex gap-2">
                  <select
                    value={simZoneId}
                    onChange={(e) => setSimZoneId(e.target.value)}
                    className="flex-1 rounded-lg border border-white/10 bg-[#14181f] px-2.5 py-2 font-mono text-xs text-zinc-100"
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
                    className="rounded-lg bg-red-600 px-3.5 py-2 font-mono text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-40"
                  >
                    Trigger -11.4°C
                  </button>
                </div>
              </div>

              {/* Broadcast Advisory Block */}
              <form
                onSubmit={handleSendAdvisory}
                className="rounded-xl border border-white/10 bg-[#0b0d10] p-3.5"
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-amber-300">
                  Send Broadcast Banner to Citizen PWA (/app)
                </span>
                <div className="mt-2 flex gap-2">
                  <select
                    value={advSeverity}
                    onChange={(e) => setAdvSeverity(e.target.value as "INFO" | "WARNING" | "CRITICAL")}
                    className="rounded-lg border border-white/10 bg-[#14181f] px-2 py-2 font-mono text-xs text-zinc-200"
                  >
                    <option value="INFO">INFO</option>
                    <option value="WARNING">WARNING</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                  <input
                    value={advMessage}
                    onChange={(e) => setAdvMessage(e.target.value)}
                    placeholder="e.g. Dense fog & 4°C plunge in North Delhi — stay indoors"
                    className="flex-1 rounded-lg border border-white/10 bg-[#14181f] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-400/50"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !advMessage.trim() || adminUser.adminTier === "CAMP"}
                  className="mt-2.5 w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-2 font-mono text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  Broadcast Live Advisory
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
