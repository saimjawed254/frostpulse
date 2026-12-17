"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import DotMatrixChart from "@/components/DotMatrixChart";
import ThermalDropTree from "@/components/ThermalDropTree";
import ZoomableCard from "@/components/ZoomableCard";
import type { WeatherGridPoint } from "@/lib/weatherApi";
import { api, loadStoredUser } from "@/lib/apiClient";
import { makeMockJudgeUser } from "@/lib/mockData";
import { connectRealtime } from "@/lib/wsClient";
import {
  isInJurisdiction,
  type AdminTier,
  type CampStatus,
  type Incident,
  type MapMemberPin,
  type MapVolunteer,
  type NearestVolunteer,
  type Shelter,
  type UserProfile,
  type Zone,
} from "@/types/frostpulse";

const DelhiTacticalMap = dynamic(() => import("@/components/DelhiTacticalMap"), { ssr: false });

type CardId = "THERMAL" | "REQUESTS" | "STATS" | "CAMPS" | null;

export default function AdminCommandCenterPage() {
  const router = useRouter();
  const [adminUser, setAdminUser] = useState<UserProfile>(() => {
    const stored = loadStoredUser();
    return stored && stored.role === "admin" ? stored : makeMockJudgeUser("admin", "HQ", null);
  });

  const [zones, setZones] = useState<Zone[]>([]);
  const [weatherGrid, setWeatherGrid] = useState<WeatherGridPoint[]>([]);
  const [weatherSource, setWeatherSource] = useState<string>("OPEN_METEO_LIVE");
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [volunteers, setVolunteers] = useState<MapVolunteer[]>([]);
  const [members, setMembers] = useState<MapMemberPin[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [allIncidents, setAllIncidents] = useState<Incident[]>([]);

  const [expandedCard, setExpandedCard] = useState<CardId>(null);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [focusCoords, setFocusCoords] = useState<{ lat: number; lon: number; zoom: number } | null>(
    null
  );
  const [nearest, setNearest] = useState<{ volunteers: NearestVolunteer[]; shelters: Shelter[] }>({
    volunteers: [],
    shelters: [],
  });
  const [selectedVolunteerId, setSelectedVolunteerId] = useState("");
  const [selectedShelterId, setSelectedShelterId] = useState("");
  const [reliefItemsText, setReliefItemsText] = useState("2 Thermal Blankets, BP Med Kit");
  const [simZoneId, setSimZoneId] = useState("zone_jahangirpuri");
  const [advisoryZoneId, setAdvisoryZoneId] = useState<string>("ALL");
  const [advisoryMsg, setAdvisoryMsg] = useState(
    "Severe cold-wave advisory: stay indoors and assist elderly neighbors."
  );

  const [cardNotice, setCardNotice] = useState<Partial<Record<Exclude<CardId, null>, string>>>({});

  const pushNotice = useCallback((card: Exclude<CardId, null>, text: string) => {
    setCardNotice((prev) => ({ ...prev, [card]: text }));
    setTimeout(() => {
      setCardNotice((prev) => ({ ...prev, [card]: undefined }));
    }, 4500);
  }, []);

  const refreshAll = useCallback(async () => {
    const [liveWeather, s, v, m, activeInc, allInc] = await Promise.all([
      api.zones.liveGrid(),
      api.shelters.list(),
      api.volunteers.list(),
      api.members.list(),
      api.incidents.list("ACTIVE"),
      api.incidents.list("ALL"),
    ]);
    const z = liveWeather.zones;
    setZones(z);
    setWeatherGrid(liveWeather.gridPoints);
    setWeatherSource(liveWeather.source);
    setShelters(s);
    setVolunteers(v);
    setMembers(m);
    setIncidents(activeInc);
    setAllIncidents(allInc);
    setSelectedIncident((prev) =>
      prev ? allInc.find((i) => i.incidentId === prev.incidentId) || prev : activeInc[0] ?? null
    );
  }, []);

  useEffect(() => {
    refreshAll();
    return connectRealtime(
      { userId: adminUser.userId, role: "admin" },
      (msg) => {
        refreshAll();
        if (msg.event === "SOS_CREATED") {
          const inc = msg.payload as Incident;
          pushNotice("REQUESTS", `NEW ${inc?.type || "SOS"} · ${inc?.zoneName || ""}`);
        } else if (msg.event === "ESCALATION_2KM") {
          pushNotice("REQUESTS", "ESCALATED TO WIDE-AREA BROADCAST");
        } else if (msg.event === "ZONE_ALERT") {
          const z = msg.payload as Zone;
          pushNotice("THERMAL", `COLD-SNAP ${z?.name || ""} ${z?.deltaT6h ?? ""}°C`);
        } else if (msg.event === "CAMP_TASK_ASSIGNED") {
          pushNotice("CAMPS", "NEW CAMP RELIEF ORDER");
        } else if (msg.event === "BROADCAST_ALERT") {
          pushNotice("STATS", "CITY/WARD ADVISORY ISSUED");
        }
      },
      refreshAll
    );
  }, [adminUser.userId, refreshAll, pushNotice]);

  async function selectIncident(inc: Incident, expandRequests = false) {
    setSelectedIncident(inc);
    setFocusCoords({ lat: inc.lat, lon: inc.lon, zoom: 13.4 });
    const data = await api.incidents.nearest(inc.incidentId);
    setNearest(data);
    setSelectedVolunteerId(data.volunteers[0]?.userId ?? "");
    setSelectedShelterId(data.shelters[0]?.shelterId ?? "");
    if (expandRequests) setExpandedCard("REQUESTS");
  }

  // Strict non-overlapping duty helper:
  // - WARD can always assign within their ward
  // - HQ can assign ONLY when Ward requested HQ cross-ward backup (hqBackupRequested === true)
  const canAssignIncident = (inc: Incident): boolean => {
    if (adminUser.adminTier === "WARD") return inc.zoneId === adminUser.scopeId;
    if (adminUser.adminTier === "HQ") return inc.hqBackupRequested;
    return false;
  };

  // Only CAMP desk can physically mark PREPARING / HANDED_OVER / ARRIVED
  const canConfirmCampHandoff = (inc: Incident): boolean =>
    adminUser.adminTier === "CAMP" && adminUser.scopeId === inc.targetShelterId;

  async function handleAssign() {
    if (!selectedIncident || !selectedVolunteerId || !canAssignIncident(selectedIncident)) return;
    const updated = await api.incidents.assign(selectedIncident.incidentId, {
      volunteerId: selectedVolunteerId,
      targetShelterId: selectedShelterId || null,
      reliefItems: reliefItemsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setSelectedIncident(updated);
    await refreshAll();
  }

  async function handleCampStatus(incId: string, campStatus: CampStatus) {
    const updated = await api.incidents.updateCampStatus(incId, { campStatus });
    if (selectedIncident?.incidentId === incId) setSelectedIncident(updated);
    await refreshAll();
  }

  async function handleRequestBackup(incId: string) {
    const updated = await api.incidents.requestBackup(
      incId,
      `Cross-ward backup requested by ${adminUser.adminTier} (${adminUser.scopeId})`
    );
    setSelectedIncident(updated);
    await refreshAll();
  }

  async function handleSendAdvisory() {
    if (!advisoryMsg.trim()) return;
    const targetZone =
      adminUser.adminTier === "WARD"
        ? adminUser.scopeId ?? null
        : advisoryZoneId === "ALL"
        ? null
        : advisoryZoneId;
    await api.broadcasts.send({
      senderTier: adminUser.adminTier || "HQ",
      zoneId: targetZone,
      message: advisoryMsg.trim(),
      severity: "WARNING",
    });
    pushNotice("STATS", "ADVISORY BROADCASTED TO MOBILE APP");
  }

  async function switchScope(tier: AdminTier, scopeId: string | null) {
    const res = await api.auth.judgeLogin("admin", tier, scopeId);
    setAdminUser(res.user);
    setSelectedIncident(null);
    if (tier === "WARD" && scopeId) {
      const z = zones.find((zn) => zn.zoneId === scopeId);
      if (z) setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.2 });
    } else if (tier === "CAMP" && scopeId) {
      const s = shelters.find((sh) => sh.shelterId === scopeId);
      if (s) setFocusCoords({ lat: s.lat, lon: s.lon, zoom: 13.5 });
    } else {
      setFocusCoords({ lat: 28.65, lon: 77.14, zoom: 10.7 });
    }
  }

  const criticalCount = useMemo(
    () => zones.filter((z) => z.riskLevel === "CRITICAL").length,
    [zones]
  );
  const readyDrivers = useMemo(
    () => volunteers.filter((v) => v.unitRole === "RELIEF_DRIVER").length,
    [volunteers]
  );
  const totalOpenBeds = useMemo(
    () => shelters.reduce((acc, s) => acc + s.bedsOpen, 0),
    [shelters]
  );
  const totalOpenBlankets = useMemo(
    () => shelters.reduce((acc, s) => acc + s.blanketsOpen, 0),
    [shelters]
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#08090b] text-stone-100">
      {/* FULL-SCREEN GRAYSCALE DELHI MAP + DAMPENED HEATMAP */}
      <div className="fixed inset-0 z-0">
        <DelhiTacticalMap
          adminUser={adminUser}
          zones={zones}
          weatherGrid={weatherGrid}
          weatherSource={weatherSource}
          shelters={shelters}
          volunteers={volunteers}
          members={members}
          incidents={incidents}
          selectedIncidentId={selectedIncident?.incidentId ?? null}
          focusCoords={focusCoords}
          onSwitchScope={switchScope}
          onSelectIncident={(inc) => selectIncident(inc, true)}
          onSelectZone={(z) => setSimZoneId(z.zoneId)}
        />
      </div>

      {/* CARD 1 (TOP-LEFT): WARD THERMAL DROP TREE */}
      <ZoomableCard
        title="WARD THERMAL DROP TREE (HIGHEST DROP TOP)"
        cornerClass="top-3 left-3"
        width={760}
        height={475}
        miniScale={0.33}
        isExpanded={expandedCard === "THERMAL"}
        onExpand={() => setExpandedCard("THERMAL")}
        onCollapse={() => setExpandedCard(null)}
        notificationText={cardNotice.THERMAL}
        accentColor="amber"
      >
        <ThermalDropTree
          zones={zones}
          shelters={shelters}
          adminUser={adminUser}
          onFocusZone={(z) => {
            setFocusCoords({ lat: z.lat, lon: z.lon, zoom: 12.2 });
            setExpandedCard(null);
          }}
          onTriggerCheckin={async (zoneId) => {
            await api.checkins.trigger(zoneId);
            await refreshAll();
          }}
        />
      </ZoomableCard>

      {/* CARD 2 (BOTTOM-LEFT): ACTIVE & RECENT REQUESTS + SUBSIDIARITY DISPATCH */}
      <ZoomableCard
        title={`ACTIVE & RECENT REQUESTS (${incidents.length} LIVE)`}
        cornerClass="bottom-3 left-3"
        width={780}
        height={500}
        miniScale={0.33}
        isExpanded={expandedCard === "REQUESTS"}
        onExpand={() => setExpandedCard("REQUESTS")}
        onCollapse={() => setExpandedCard(null)}
        notificationText={cardNotice.REQUESTS}
        accentColor="red"
      >
        <div className="grid h-full grid-cols-12 gap-4">
          <div className="col-span-5 space-y-2 overflow-y-auto pr-1 fp-scroll">
            {allIncidents.map((inc) => {
              const inScope = isInJurisdiction(
                { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                adminUser
              );
              const selected = selectedIncident?.incidentId === inc.incidentId;
              return (
                <button
                  key={inc.incidentId}
                  disabled={!inScope}
                  onClick={() => selectIncident(inc, false)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    !inScope
                      ? "cursor-not-allowed border-stone-800/50 opacity-25"
                      : selected
                      ? "border-red-500 bg-red-950/35"
                      : "border-stone-800 bg-black/45 hover:border-amber-500/40"
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className={inc.type === "SOS" ? "font-bold text-red-400" : "font-bold text-amber-300"}>
                      {inc.type} · {inc.incidentId.toUpperCase()}
                    </span>
                    <span className="text-stone-300">SEV {inc.triage.severityScore}/10</span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-white">{inc.reporterName}</div>
                  <div className="mt-0.5 flex justify-between font-mono text-[10px] text-stone-400">
                    <span>{inc.zoneName}</span>
                    <span>{inc.hqBackupRequested ? "HQ BACKUP REQ" : inc.status}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="col-span-7 overflow-y-auto rounded-xl border border-stone-800 bg-black/40 p-4 fp-scroll">
            {!selectedIncident ? (
              <p className="text-xs text-stone-400">Select a request to inspect.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-start justify-between border-b border-stone-800 pb-2.5">
                  <div>
                    <div className="font-mono text-[10px] font-bold text-red-400">
                      {selectedIncident.type} // {selectedIncident.status}
                    </div>
                    <h3 className="text-base font-bold text-white">{selectedIncident.reporterName}</h3>
                    <p className="text-xs text-stone-400">{selectedIncident.notes}</p>
                  </div>
                  <button
                    onClick={() => {
                      setFocusCoords({ lat: selectedIncident.lat, lon: selectedIncident.lon, zoom: 13.8 });
                      setExpandedCard(null);
                    }}
                    className="rounded-lg border border-stone-700 px-2.5 py-1 font-mono text-[10px] text-amber-300"
                  >
                    Locate on Map
                  </button>
                </div>

                <div className="rounded-lg border border-stone-800 bg-black/45 p-2.5">
                  <div className="font-mono text-[10px] font-bold text-amber-300">
                    BEDROCK TRIAGE & CHECKLIST
                  </div>
                  <p className="mt-1 text-xs text-stone-300">{selectedIncident.triage.rationale}</p>
                  <ul className="mt-1.5 space-y-0.5 font-mono text-[10px] text-stone-400">
                    {selectedIncident.triage.checklist.map((c, idx) => (
                      <li key={idx}>0{idx + 1}. {c}</li>
                    ))}
                  </ul>
                </div>

                {/* Subsidiarity Rule: Higher tiers observe, cannot hijack lower tier duties unless backup requested */}
                {canAssignIncident(selectedIncident) ? (
                  <div className="space-y-2 font-mono text-[11px]">
                    <div className="text-[10px] font-bold text-amber-300">
                      {adminUser.adminTier === "HQ"
                        ? "HQ CROSS-WARD BACKUP DISPATCH (REQUESTED BY WARD)"
                        : "WARD RESPONDER & CAMP ASSIGNMENT"}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={selectedVolunteerId}
                        onChange={(e) => setSelectedVolunteerId(e.target.value)}
                        className="rounded-lg border border-stone-700 bg-[#0d0a08] px-2 py-1.5"
                      >
                        {nearest.volunteers.map((v) => (
                          <option key={v.userId} value={v.userId}>
                            {v.name} ({v.distanceM}m)
                          </option>
                        ))}
                      </select>
                      <select
                        value={selectedShelterId}
                        onChange={(e) => setSelectedShelterId(e.target.value)}
                        className="rounded-lg border border-stone-700 bg-[#0d0a08] px-2 py-1.5"
                      >
                        <option value="">No Camp Order</option>
                        {nearest.shelters.map((s) => (
                          <option key={s.shelterId} value={s.shelterId}>
                            {s.name} ({s.distanceM}m)
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      value={reliefItemsText}
                      onChange={(e) => setReliefItemsText(e.target.value)}
                      className="w-full rounded-lg border border-stone-700 bg-[#0d0a08] px-2.5 py-1.5"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={handleAssign}
                        className="flex-1 rounded-xl bg-amber-500 py-2 font-bold text-black"
                      >
                        Assign & Notify Camp
                      </button>
                      {adminUser.adminTier === "WARD" && !selectedIncident.hqBackupRequested && (
                        <button
                          onClick={() => handleRequestBackup(selectedIncident.incidentId)}
                          className="rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-2 text-red-200"
                        >
                          Request HQ Backup
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-stone-800 bg-black/45 p-3 font-mono text-[10.5px] text-stone-300">
                    <div className="font-bold text-amber-300">
                      {adminUser.adminTier === "HQ"
                        ? "HQ OVERSIGHT MODE (READ-ONLY DISPATCH)"
                        : "CAMP DESK VIEW-ONLY"}
                    </div>
                    <p className="mt-1 text-stone-400">
                      {adminUser.adminTier === "HQ"
                        ? `Local dispatch belongs to ${selectedIncident.zoneName} Ward Officer. HQ can observe everything, issue warnings below, or dispatch cross-ward if Ward requests backup.`
                        : "Volunteer dispatch is handled by your Ward Officer. Manage physical supply handoffs in the Camps card."}
                    </p>
                    {adminUser.adminTier === "HQ" && (
                      <button
                        onClick={async () => {
                          await api.broadcasts.send({
                            senderTier: "HQ",
                            zoneId: selectedIncident.zoneId,
                            message: `HQ WARNING (${selectedIncident.zoneName}): Prioritize ${selectedIncident.type} ${selectedIncident.incidentId.toUpperCase()}.`,
                            severity: "CRITICAL",
                          });
                          pushNotice("REQUESTS", `HQ WARNING SENT TO ${selectedIncident.zoneName}`);
                        }}
                        className="mt-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 font-bold text-amber-200"
                      >
                        Issue HQ Advisory to {selectedIncident.zoneName}
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-1 border-t border-stone-800 pt-2 font-mono text-[10px] text-stone-400">
                  {selectedIncident.timeline.map((t, idx) => (
                    <div key={idx}>
                      <span className="text-amber-300">{t.event}:</span> {t.detail}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </ZoomableCard>

      {/* CARD 3 (TOP-RIGHT): STATS, ADVISORIES & COLD-SNAP SIMULATOR */}
      <ZoomableCard
        title="CITY STATS, ADVISORIES & SIMULATOR"
        cornerClass="top-3 right-3"
        width={690}
        height={460}
        miniScale={0.33}
        isExpanded={expandedCard === "STATS"}
        onExpand={() => setExpandedCard("STATS")}
        onCollapse={() => setExpandedCard(null)}
        notificationText={cardNotice.STATS}
        accentColor="slate"
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-4 gap-3 font-mono">
            <div className="rounded-xl border border-stone-800 bg-black/45 p-3">
              <div className="text-2xl font-bold text-red-400">{incidents.length}</div>
              <div className="text-[10px] text-stone-400">ACTIVE REQUESTS</div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-black/45 p-3">
              <div className="text-2xl font-bold text-amber-400">{criticalCount}</div>
              <div className="text-[10px] text-stone-400">CRITICAL ZONES</div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-black/45 p-3">
              <div className="text-2xl font-bold text-stone-100">{readyDrivers}</div>
              <div className="text-[10px] text-stone-400">RELIEF DRIVERS</div>
            </div>
            <div className="rounded-xl border border-stone-800 bg-black/45 p-3">
              <div className="text-2xl font-bold text-amber-200">{totalOpenBeds}</div>
              <div className="text-[10px] text-stone-400">BEDS ({totalOpenBlankets} BLKT)</div>
            </div>
          </div>

          {/* Issue City / Ward Warning (HQ & WARD duty) */}
          {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
            <div className="rounded-xl border border-amber-500/30 bg-black/45 p-3 font-mono text-xs">
              <div className="mb-1.5 font-bold text-amber-300">
                ISSUE ALERT / ADVISORY ({adminUser.adminTier})
              </div>
              <div className="flex gap-2">
                {adminUser.adminTier === "HQ" && (
                  <select
                    value={advisoryZoneId}
                    onChange={(e) => setAdvisoryZoneId(e.target.value)}
                    className="rounded-lg border border-stone-700 bg-[#0d0a08] px-2 py-1.5 text-xs"
                  >
                    <option value="ALL">All Delhi</option>
                    {zones.map((z) => (
                      <option key={z.zoneId} value={z.zoneId}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  value={advisoryMsg}
                  onChange={(e) => setAdvisoryMsg(e.target.value)}
                  className="flex-1 rounded-lg border border-stone-700 bg-[#0d0a08] px-2.5 py-1.5 text-xs"
                />
                <button
                  onClick={handleSendAdvisory}
                  className="rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-black"
                >
                  Broadcast
                </button>
              </div>
            </div>
          )}

          {/* Cold-Snap Simulator (HQ Only) */}
          <div className="rounded-xl border border-stone-800 bg-black/45 p-3 font-mono text-xs">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-stone-200">COLD-SNAP SIMULATOR (HQ ONLY)</span>
              <DotMatrixChart
                values={zones.map((z) => Math.max(1, Math.round(Math.abs(z.deltaT6h))))}
                maxValue={15}
                accent="red"
              />
            </div>
            <div className="flex gap-2">
              <select
                value={simZoneId}
                onChange={(e) => setSimZoneId(e.target.value)}
                className="flex-1 rounded-lg border border-stone-700 bg-[#0d0a08] px-3 py-2 text-xs"
              >
                {zones.map((z) => (
                  <option key={z.zoneId} value={z.zoneId}>
                    {z.wardCode} · {z.name} ({z.tempC}°C)
                  </option>
                ))}
              </select>
              <button
                disabled={adminUser.adminTier !== "HQ"}
                onClick={async () => {
                  await api.simulator.triggerColdSnap({
                    zoneId: simZoneId,
                    tempDropC: 11.4,
                    newTempC: 6.4,
                    visibilityM: 90,
                    triggerSeniorCheckins: true,
                  });
                  await refreshAll();
                }}
                className="rounded-xl bg-red-600 px-4 py-2 font-bold text-white disabled:opacity-40"
              >
                Inject -11.4°C Drop
              </button>
              <button
                disabled={adminUser.adminTier !== "HQ"}
                onClick={async () => {
                  await api.simulator.reset();
                  await refreshAll();
                }}
                className="rounded-xl border border-stone-700 px-3 py-2 text-stone-300 disabled:opacity-40"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="flex justify-between font-mono text-xs">
            <button
              onClick={() => router.push("/app")}
              className="rounded-xl border border-stone-700 px-4 py-2 text-stone-200 hover:border-amber-400"
            >
              Open User PWA (/app)
            </button>
            <button
              onClick={() => router.push("/")}
              className="rounded-xl border border-stone-700 px-4 py-2 text-stone-400 hover:text-white"
            >
              Entry / Role Switcher (/)
            </button>
          </div>
        </div>
      </ZoomableCard>

      {/* CARD 4 (BOTTOM-RIGHT): CAMPS, DRIVERS & CAMP-DESK HANDOFFS */}
      <ZoomableCard
        title={`CAMPS & DRIVERS [${adminUser.adminTier || "HQ"}]`}
        cornerClass="bottom-3 right-3"
        width={740}
        height={470}
        miniScale={0.33}
        isExpanded={expandedCard === "CAMPS"}
        onExpand={() => setExpandedCard("CAMPS")}
        onCollapse={() => setExpandedCard(null)}
        notificationText={cardNotice.CAMPS}
        accentColor="amber"
      >
        <div className="space-y-4">
          <div>
            <div className="mb-2 font-mono text-[10.5px] font-bold text-amber-300">
              CAMP RELIEF ORDERS (PHYSICAL HANDOFF BY CAMP DESK ONLY)
            </div>
            <div className="space-y-2">
              {incidents
                .filter((i) => i.targetShelterId)
                .map((inc) => {
                  const inScope = isInJurisdiction(
                    { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                    adminUser
                  );
                  const editable = canConfirmCampHandoff(inc);
                  return (
                    <div
                      key={inc.incidentId}
                      className={`flex items-center justify-between rounded-xl border border-stone-800 bg-black/45 p-3 text-xs ${
                        inScope ? "" : "opacity-30"
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-white">
                          {inc.targetShelterName} ← {inc.reporterName}
                        </div>
                        <div className="font-mono text-[10px] text-stone-400">
                          Items: {inc.reliefItems?.join(", ") || "Intake"} · Status: {inc.campStatus}
                        </div>
                      </div>
                      {editable ? (
                        <div className="flex gap-1 font-mono text-[10px]">
                          {(["PREPARING", "HANDED_OVER", "ARRIVED"] as CampStatus[]).map((st) => (
                            <button
                              key={st}
                              onClick={() => handleCampStatus(inc.incidentId, st)}
                              className="rounded border border-amber-500/35 bg-amber-500/15 px-2 py-1 text-amber-200 hover:bg-amber-500/25"
                            >
                              {st.replace("_", " ")}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="font-mono text-[10px] text-stone-500">
                          {inScope ? "Camp Desk Action" : "Outside Scope"}
                        </span>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>

          <div>
            <div className="mb-2 font-mono text-[10.5px] font-bold text-stone-400">
              RELIEF DRIVERS & VOLUNTEER UNITS ({volunteers.length})
            </div>
            <div className="grid grid-cols-2 gap-2">
              {volunteers.slice(0, 12).map((v) => {
                const inScope =
                  adminUser.adminTier === "CAMP"
                    ? false
                    : isInJurisdiction({ zoneId: v.zoneId }, adminUser);
                return (
                  <div
                    key={v.userId}
                    className={`rounded-xl border border-stone-800 bg-black/40 p-2.5 text-xs ${
                      inScope ? "" : "opacity-30"
                    }`}
                  >
                    <div className="font-semibold text-white">{v.name}</div>
                    <div className="font-mono text-[10px] text-stone-400">
                      {v.vehicle || v.skills.join(", ")} · {v.available ? "Ready" : "Active Mission"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </ZoomableCard>
    </div>
  );
}
