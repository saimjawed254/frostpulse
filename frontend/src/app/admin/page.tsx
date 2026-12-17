"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import DotMatrixChart from "@/components/DotMatrixChart";
import ThermalDropTree from "@/components/ThermalDropTree";
import ZoomableCard from "@/components/ZoomableCard";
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

  // Animated drop-in notification banners inside individual mini-cards
  const [cardNotice, setCardNotice] = useState<Partial<Record<Exclude<CardId, null>, string>>>({});

  const pushNotice = useCallback((card: Exclude<CardId, null>, text: string) => {
    setCardNotice((prev) => ({ ...prev, [card]: text }));
    setTimeout(() => {
      setCardNotice((prev) => ({ ...prev, [card]: undefined }));
    }, 4500);
  }, []);

  const refreshAll = useCallback(async () => {
    const [z, s, v, m, activeInc, allInc] = await Promise.all([
      api.zones.list(),
      api.shelters.list(),
      api.volunteers.list(),
      api.members.list(),
      api.incidents.list("ACTIVE"),
      api.incidents.list("ALL"),
    ]);
    setZones(z);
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
          pushNotice("REQUESTS", "ESCALATED TO 2KM BROADCAST");
        } else if (msg.event === "ZONE_ALERT") {
          const z = msg.payload as Zone;
          pushNotice("THERMAL", `COLD-SNAP ${z?.name || ""} ${z?.deltaT6h ?? ""}°C`);
        } else if (msg.event === "CAMP_TASK_ASSIGNED") {
          pushNotice("CAMPS", "NEW CAMP RELIEF ORDER");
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

  async function handleAssign() {
    if (!selectedIncident || !selectedVolunteerId) return;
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
      `Backup requested by ${adminUser.adminTier} (${adminUser.scopeId})`
    );
    setSelectedIncident(updated);
    await refreshAll();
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
      {/* FULL-SCREEN PROGRESSIVE-ZOOM GRAYSCALE + DAMPENED HEATMAP DELHI MAP */}
      <div className="fixed inset-0 z-0">
        <DelhiTacticalMap
          adminUser={adminUser}
          zones={zones}
          shelters={shelters}
          volunteers={volunteers}
          members={members}
          incidents={incidents}
          selectedIncidentId={selectedIncident?.incidentId ?? null}
          focusCoords={focusCoords}
          onSelectIncident={(inc) => selectIncident(inc, true)}
          onSelectZone={(z) => setSimZoneId(z.zoneId)}
        />
      </div>

      {/* CARD 1 (TOP-LEFT MINI -> ZOOM): WARD THERMAL DROP TREE */}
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

      {/* CARD 2 (BOTTOM-LEFT MINI -> ZOOM): ACTIVE & RECENT REQUESTS + DISPATCH */}
      <ZoomableCard
        title={`ACTIVE & RECENT REQUESTS (${incidents.length} LIVE)`}
        cornerClass="bottom-3 left-3"
        width={780}
        height={495}
        miniScale={0.33}
        isExpanded={expandedCard === "REQUESTS"}
        onExpand={() => setExpandedCard("REQUESTS")}
        onCollapse={() => setExpandedCard(null)}
        notificationText={cardNotice.REQUESTS}
        accentColor="red"
      >
        <div className="grid h-full grid-cols-12 gap-4">
          {/* Request List */}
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
                      ? "cursor-not-allowed border-stone-800/50 opacity-30"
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
                    <span>{inc.status}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Request Detail + Dispatch */}
          <div className="col-span-7 overflow-y-auto rounded-xl border border-stone-800 bg-black/40 p-4 fp-scroll">
            {!selectedIncident ? (
              <p className="text-xs text-stone-400">Select a request to view details and assign responders.</p>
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

                {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
                  <div className="space-y-2 font-mono text-[11px]">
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
                      {adminUser.adminTier !== "HQ" && (
                        <button
                          onClick={() => handleRequestBackup(selectedIncident.incidentId)}
                          className="rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-2 text-red-200"
                        >
                          HQ Backup
                        </button>
                      )}
                    </div>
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

      {/* CARD 3 (TOP-RIGHT MINI -> ZOOM): CITY STATS, EXECUTION TAPE & COLD-SNAP SIMULATOR */}
      <ZoomableCard
        title="COMMAND STATS & SIMULATOR"
        cornerClass="top-3 right-3"
        width={680}
        height={440}
        miniScale={0.33}
        isExpanded={expandedCard === "STATS"}
        onExpand={() => setExpandedCard("STATS")}
        onCollapse={() => setExpandedCard(null)}
        notificationText={cardNotice.STATS}
        accentColor="slate"
      >
        <div className="space-y-4">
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

          <div className="flex items-center justify-between rounded-xl border border-stone-800 bg-black/45 p-3">
            <div>
              <div className="font-mono text-[10px] text-stone-400">WEATHER MODEL BASELINE</div>
              <div className="text-xs text-stone-200">
                Open-Meteo 9–11km grid interpolated to 10 Delhi Zones & 290 Municipal Wards
              </div>
            </div>
            <DotMatrixChart
              values={zones.map((z) => Math.max(1, Math.round(Math.abs(z.deltaT6h))))}
              maxValue={15}
              accent="red"
            />
          </div>

          {/* Simulator Controls */}
          <div className="rounded-xl border border-amber-500/30 bg-black/45 p-3.5 font-mono text-xs">
            <div className="mb-2 font-bold text-amber-300">COLD-SNAP & FOG SIMULATOR (HQ)</div>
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

      {/* CARD 4 (BOTTOM-RIGHT MINI -> ZOOM): CAMPS, DRIVERS & JURISDICTION SCOPE */}
      <ZoomableCard
        title={`CAMPS, DRIVERS & SCOPE [${adminUser.adminTier || "HQ"}]`}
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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-800 bg-black/45 p-3 font-mono text-xs">
            <span className="text-amber-300">JURISDICTION LEVEL:</span>
            <select
              value={`${adminUser.adminTier || "HQ"}:${adminUser.scopeId || ""}`}
              onChange={(e) => {
                const [tier, id] = e.target.value.split(":");
                switchScope(tier as AdminTier, id || null);
              }}
              className="rounded-lg border border-amber-500/40 bg-[#0d0a08] px-3 py-1.5 text-xs text-white"
            >
              <option value="HQ:">HQ // ALL DELHI</option>
              <option value="WARD:zone_jahangirpuri">WARD // JAHANGIRPURI</option>
              <option value="WARD:zone_kashmere_gate">WARD // KASHMERE GATE</option>
              <option value="CAMP:shl_01">CAMP DESK // RAIN BASERA #14</option>
            </select>
          </div>

          {/* Camp Relief Orders */}
          <div>
            <div className="mb-2 font-mono text-[10.5px] font-bold text-amber-300">
              ACTIVE CAMP RELIEF ORDERS
            </div>
            <div className="space-y-2">
              {incidents
                .filter((i) => i.targetShelterId)
                .map((inc) => {
                  const canAck =
                    adminUser.adminTier === "HQ" ||
                    (adminUser.adminTier === "CAMP" && adminUser.scopeId === inc.targetShelterId);
                  return (
                    <div
                      key={inc.incidentId}
                      className="flex items-center justify-between rounded-xl border border-stone-800 bg-black/45 p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-white">
                          {inc.targetShelterName} ← {inc.reporterName}
                        </div>
                        <div className="font-mono text-[10px] text-stone-400">
                          Items: {inc.reliefItems?.join(", ") || "Intake"} · Status: {inc.campStatus}
                        </div>
                      </div>
                      {canAck && (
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
                      )}
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Active Relief Drivers */}
          <div>
            <div className="mb-2 font-mono text-[10.5px] font-bold text-stone-400">
              RELIEF DRIVERS & VOLUNTEER UNITS
            </div>
            <div className="grid grid-cols-2 gap-2">
              {volunteers.map((v) => (
                <div
                  key={v.userId}
                  className="rounded-xl border border-stone-800 bg-black/40 p-2.5 text-xs"
                >
                  <div className="font-semibold text-white">{v.name}</div>
                  <div className="font-mono text-[10px] text-stone-400">
                    {v.vehicle || v.skills.join(", ")} · {v.available ? "Ready" : "Active Mission"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </ZoomableCard>
    </div>
  );
}
