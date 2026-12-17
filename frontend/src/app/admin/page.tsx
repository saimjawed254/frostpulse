"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import DotMatrixChart from "@/components/DotMatrixChart";
import HierarchyGraph from "@/components/HierarchyGraph";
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

export default function AdminCommandCenterPage() {
  const router = useRouter();
  const [adminUser, setAdminUser] = useState<UserProfile>(() => {
    const stored = loadStoredUser();
    return stored && stored.role === "admin" ? stored : makeMockJudgeUser("admin", "HQ", null);
  });

  const [viewMode, setViewMode] = useState<"MAP" | "HIERARCHY">("MAP");
  const [zones, setZones] = useState<Zone[]>([]);
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [volunteers, setVolunteers] = useState<MapVolunteer[]>([]);
  const [members, setMembers] = useState<MapMemberPin[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [selectedZone, setSelectedZone] = useState<Zone | null>(null);
  const [nearest, setNearest] = useState<{ volunteers: NearestVolunteer[]; shelters: Shelter[] }>({
    volunteers: [],
    shelters: [],
  });
  const [selectedVolunteerId, setSelectedVolunteerId] = useState("");
  const [selectedShelterId, setSelectedShelterId] = useState("");
  const [reliefItemsText, setReliefItemsText] = useState("2 Thermal Blankets, BP Med Kit");
  const [simOpen, setSimOpen] = useState(false);
  const [simZoneId, setSimZoneId] = useState("zone_jahangirpuri");
  const [leftTab, setLeftTab] = useState<"INCIDENTS" | "WARDS">("INCIDENTS");

  const refreshAll = useCallback(async () => {
    const [z, s, v, m, inc] = await Promise.all([
      api.zones.list(),
      api.shelters.list(),
      api.volunteers.list(),
      api.members.list(),
      api.incidents.list("ACTIVE"),
    ]);
    setZones(z);
    setShelters(s);
    setVolunteers(v);
    setMembers(m);
    setIncidents(inc);
    setSelectedIncident((prev) =>
      prev ? inc.find((i) => i.incidentId === prev.incidentId) || prev : null
    );
    setSelectedZone((prev) =>
      prev ? z.find((zn) => zn.zoneId === prev.zoneId) || prev : z[0] ?? null
    );
  }, []);

  useEffect(() => {
    refreshAll();
    return connectRealtime(
      { userId: adminUser.userId, role: "admin" },
      () => refreshAll(),
      refreshAll
    );
  }, [adminUser.userId, refreshAll]);

  async function openIncident(inc: Incident) {
    setSelectedIncident(inc);
    const data = await api.incidents.nearest(inc.incidentId);
    setNearest(data);
    setSelectedVolunteerId(data.volunteers[0]?.userId ?? "");
    setSelectedShelterId(data.shelters[0]?.shelterId ?? "");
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

  async function handleCampStatus(campStatus: CampStatus) {
    if (!selectedIncident) return;
    const updated = await api.incidents.updateCampStatus(selectedIncident.incidentId, { campStatus });
    setSelectedIncident(updated);
    await refreshAll();
  }

  async function handleRequestBackup() {
    if (!selectedIncident) return;
    const updated = await api.incidents.requestBackup(
      selectedIncident.incidentId,
      `Backup requested by ${adminUser.adminTier} (${adminUser.scopeId})`
    );
    setSelectedIncident(updated);
    await refreshAll();
  }

  async function switchScope(tier: AdminTier, scopeId: string | null) {
    const res = await api.auth.judgeLogin("admin", tier, scopeId);
    setAdminUser(res.user);
    setSelectedIncident(null);
  }

  async function triggerColdSnap() {
    await api.simulator.triggerColdSnap({
      zoneId: simZoneId,
      tempDropC: 11.4,
      newTempC: 6.4,
      visibilityM: 90,
      triggerSeniorCheckins: true,
    });
    setSimOpen(false);
    await refreshAll();
  }

  async function resetDemo() {
    await api.simulator.reset();
    setSelectedIncident(null);
    setSimOpen(false);
    await refreshAll();
  }

  const criticalCount = useMemo(
    () => zones.filter((z) => z.riskLevel === "CRITICAL").length,
    [zones]
  );
  const readyVolunteers = useMemo(
    () => volunteers.filter((v) => v.available).length,
    [volunteers]
  );

  // Live execution tape entries derived from actual incident timelines
  const liveTape = useMemo(
    () =>
      incidents
        .flatMap((inc) =>
          inc.timeline.map((t) => ({
            id: `${inc.incidentId}_${t.event}`,
            code: inc.incidentId.toUpperCase(),
            event: t.event,
            detail: t.detail,
            severity: inc.triage.severityScore,
          }))
        )
        .slice(-6)
        .reverse(),
    [incidents]
  );

  const inspectedZone =
    zones.find((z) => z.zoneId === selectedIncident?.zoneId) || selectedZone || zones[0];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#060507] text-stone-100">
      {/* FULL-PAGE BACKGROUND: 2D DELHI MAP OR CURVED BEZIER HIERARCHY GRAPH */}
      <div className="fixed inset-0 z-0">
        {viewMode === "MAP" ? (
          <DelhiTacticalMap
            adminUser={adminUser}
            zones={zones}
            shelters={shelters}
            volunteers={volunteers}
            members={members}
            incidents={incidents}
            selectedIncidentId={selectedIncident?.incidentId ?? null}
            onSelectIncident={openIncident}
            onSelectZone={(z) => {
              setSelectedZone(z);
              setSimZoneId(z.zoneId);
            }}
            onSelectShelter={() => {}}
          />
        ) : (
          <HierarchyGraph
            adminUser={adminUser}
            zones={zones}
            shelters={shelters}
            volunteers={volunteers}
            members={members}
            incidents={incidents}
            selectedIncidentId={selectedIncident?.incidentId ?? null}
            onSelectIncident={openIncident}
            onSelectZone={(z) => {
              setSelectedZone(z);
              setSelectedIncident(null);
            }}
          />
        )}
      </div>

      {/* TOP FLOATING FROSTED-GLASS HEADER (Image 2 Style) */}
      <header className="fp-glass fixed left-3 right-3 top-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]" />
            <span className="text-sm font-bold tracking-wide text-stone-100">
              FrostPulse <span className="font-mono text-[11px] font-normal text-amber-300/90">// NCT DELHI</span>
            </span>
          </div>

          {/* Primary View Mode Switcher */}
          <div className="flex rounded-xl border border-amber-500/25 bg-black/40 p-0.5 font-mono text-[10px]">
            <button
              onClick={() => setViewMode("MAP")}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                viewMode === "MAP"
                  ? "bg-amber-500/25 text-amber-200 shadow-inner"
                  : "text-stone-400 hover:text-stone-200"
              }`}
            >
              2D MAP
            </button>
            <button
              onClick={() => setViewMode("HIERARCHY")}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                viewMode === "HIERARCHY"
                  ? "bg-red-500/25 text-red-200 shadow-inner"
                  : "text-stone-400 hover:text-stone-200"
              }`}
            >
              HIERARCHY
            </button>
          </div>
        </div>

        {/* Clean Tabular Telemetry Strip */}
        <div className="hidden items-center gap-6 font-mono text-[11px] xl:flex">
          <div>
            <span className="text-stone-400">ACTIVE SOS </span>
            <span className="font-bold text-red-400">{String(incidents.length).padStart(2, "0")}</span>
          </div>
          <div>
            <span className="text-stone-400">CRITICAL ZONES </span>
            <span className="font-bold text-amber-400">{String(criticalCount).padStart(2, "0")}</span>
          </div>
          <div>
            <span className="text-stone-400">UNITS READY </span>
            <span className="font-bold text-amber-200">{String(readyVolunteers).padStart(2, "0")}</span>
          </div>
          <div>
            <span className="text-stone-400">SCOPE </span>
            <span className="font-bold text-stone-200">{adminUser.adminTier || "HQ"}</span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <select
            aria-label="Jurisdiction Scope"
            value={`${adminUser.adminTier || "HQ"}:${adminUser.scopeId || ""}`}
            onChange={(e) => {
              const [tier, id] = e.target.value.split(":");
              switchScope(tier as AdminTier, id || null);
            }}
            className="rounded-xl border border-amber-500/25 bg-[#0d0a08]/90 px-3 py-1.5 text-[11px] text-amber-100 focus:border-amber-400 focus:outline-none"
          >
            <option value="HQ:">HQ // ALL DELHI</option>
            <option value="WARD:zone_jahangirpuri">WARD // JAHANGIRPURI</option>
            <option value="WARD:zone_kashmere_gate">WARD // KASHMERE GATE</option>
            <option value="CAMP:shl_01">CAMP // RAIN BASERA #14</option>
          </select>

          {adminUser.adminTier === "HQ" && (
            <button
              onClick={() => setSimOpen(true)}
              className="rounded-xl border border-red-500/45 bg-red-500/15 px-3 py-1.5 font-semibold text-red-200 transition hover:bg-red-500/25"
            >
              + Cold-Snap Sim
            </button>
          )}
          <button
            onClick={() => router.push("/app")}
            className="rounded-xl border border-stone-700/80 bg-black/40 px-3 py-1.5 text-stone-300 transition hover:border-amber-500/40 hover:text-white"
          >
            Mobile PWA
          </button>
        </div>
      </header>

      {/* LEFT FLOATING FROSTED-GLASS RAIL (Incident Queue + Wards + Execution Tape) */}
      <aside className="fp-glass fixed bottom-16 left-3 top-[70px] z-20 flex w-[290px] flex-col overflow-hidden rounded-2xl">
        <div className="flex border-b border-amber-500/15 font-mono text-[10px] font-semibold tracking-wider">
          <button
            onClick={() => setLeftTab("INCIDENTS")}
            className={`flex-1 py-2.5 transition ${
              leftTab === "INCIDENTS"
                ? "border-b-2 border-red-500 bg-red-500/10 text-red-200"
                : "text-stone-400 hover:text-stone-200"
            }`}
          >
            ACTIVE ({incidents.length})
          </button>
          <button
            onClick={() => setLeftTab("WARDS")}
            className={`flex-1 py-2.5 transition ${
              leftTab === "WARDS"
                ? "border-b-2 border-amber-400 bg-amber-500/10 text-amber-200"
                : "text-stone-400 hover:text-stone-200"
            }`}
          >
            WARDS ({zones.length})
          </button>
        </div>

        <div className="fp-scroll flex-1 overflow-y-auto divide-y divide-stone-800/70">
          {leftTab === "INCIDENTS"
            ? incidents.map((inc) => {
                const inScope = isInJurisdiction(
                  { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
                  adminUser
                );
                const selected = selectedIncident?.incidentId === inc.incidentId;
                return (
                  <button
                    key={inc.incidentId}
                    disabled={!inScope}
                    onClick={() => openIncident(inc)}
                    className={`w-full px-3.5 py-2.5 text-left transition ${
                      !inScope
                        ? "cursor-not-allowed opacity-30"
                        : selected
                        ? "bg-red-500/15"
                        : "hover:bg-amber-500/[0.06]"
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className={inc.type === "SOS" ? "font-bold text-red-400" : "font-bold text-amber-300"}>
                        {inc.type} · {inc.incidentId.toUpperCase()}
                      </span>
                      <span className="text-stone-300">SEV {inc.triage.severityScore}/10</span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-stone-100">{inc.reporterName}</div>
                    <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-stone-400">
                      <span>{inc.zoneName}</span>
                      <span>{inc.status}</span>
                    </div>
                  </button>
                );
              })
            : zones.map((z) => {
                const inScope =
                  adminUser.adminTier === "CAMP"
                    ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                    : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
                return (
                  <button
                    key={z.zoneId}
                    disabled={!inScope}
                    onClick={() => {
                      setSelectedZone(z);
                      setSelectedIncident(null);
                    }}
                    className={`flex w-full items-center justify-between px-3.5 py-2 text-left transition ${
                      inScope ? "hover:bg-amber-500/[0.06]" : "cursor-not-allowed opacity-30"
                    }`}
                  >
                    <div>
                      <div className="font-mono text-[11px] font-semibold text-stone-200">
                        {z.wardCode} · {z.name}
                      </div>
                      <div className="font-mono text-[10px] text-stone-400">
                        ΔT {z.deltaT6h}°C · FOG {z.visibilityM}m
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs font-bold ${
                        z.riskLevel === "CRITICAL" ? "text-red-400" : "text-amber-300"
                      }`}
                    >
                      {z.tempC}°C
                    </span>
                  </button>
                );
              })}
        </div>

        {/* Image-3 Style Compact Execution Tape */}
        <div className="border-t border-amber-500/20 bg-black/35 px-3 py-2 font-mono text-[9.5px]">
          <div className="mb-1 text-[9px] font-bold tracking-wider text-amber-400">
            LIVE EXECUTION TAPE
          </div>
          <div className="space-y-1 text-stone-400">
            {liveTape.slice(0, 3).map((item) => (
              <div key={item.id} className="truncate">
                <span className={item.severity >= 8 ? "text-red-400" : "text-amber-300"}>
                  {item.code}
                </span>{" "}
                · {item.event}
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* RIGHT FLOATING FROSTED-GLASS INSPECTOR PANEL (Image 2 Style) */}
      {(selectedIncident || viewMode === "HIERARCHY") && (
        <aside className="fp-glass fp-scroll fixed bottom-16 right-3 top-[70px] z-20 flex w-[350px] flex-col overflow-y-auto rounded-2xl p-4">
          {selectedIncident ? (
            <>
              <div className="flex items-start justify-between border-b border-amber-500/15 pb-3">
                <div>
                  <span className="rounded-md border border-red-500/40 bg-red-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-300">
                    {selectedIncident.type} // {selectedIncident.status}
                  </span>
                  <h3 className="mt-2 text-lg font-bold leading-snug text-stone-100">
                    {selectedIncident.reporterName}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-stone-400">
                    {selectedIncident.zoneName} · {selectedIncident.notes}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedIncident(null)}
                  className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white"
                  aria-label="Close Inspector"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Image-2 Style Dot-Matrix Telemetry Block */}
              <div className="my-3 rounded-xl border border-amber-500/20 bg-black/35 p-3">
                <div className="flex items-center justify-between font-mono text-[10px] text-stone-400">
                  <span>THERMAL & SEVERITY INDEX</span>
                  <span className="rounded border border-amber-500/30 px-1.5 py-0.5 text-amber-300">
                    {inspectedZone?.riskLevel || "CRITICAL"}
                  </span>
                </div>
                <div className="mt-2 flex items-end justify-between">
                  <div>
                    <div className="font-mono text-2xl font-bold text-stone-100">
                      {selectedIncident.triage.severityScore}
                      <span className="text-sm text-stone-400">/10</span>
                    </div>
                    <div className="font-mono text-[10px] text-red-400">
                      ΔT {inspectedZone?.deltaT6h ?? -11.4}°C (6h)
                    </div>
                  </div>
                  <DotMatrixChart
                    values={inspectedZone?.tempHistory6h || [18, 15, 13, 10, 8, 6]}
                    accent={selectedIncident.triage.severityScore >= 8 ? "red" : "gold"}
                  />
                </div>
              </div>

              {/* 2x2 Crisp Summary Grid */}
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded-xl border border-stone-800/90 bg-black/25 p-2.5">
                  <div className="text-base font-bold text-amber-300">
                    {inspectedZone?.visibilityM ?? 95}m
                  </div>
                  <div className="text-[10px] text-stone-400">Fog Visibility</div>
                </div>
                <div className="rounded-xl border border-stone-800/90 bg-black/25 p-2.5">
                  <div className="text-base font-bold text-stone-100">
                    {selectedIncident.campStatus}
                  </div>
                  <div className="text-[10px] text-stone-400">Camp Handoff</div>
                </div>
              </div>

              {selectedIncident.photoUrl && (
                <div className="mt-3 overflow-hidden rounded-xl border border-stone-800">
                  <img
                    src={selectedIncident.photoUrl}
                    alt="Bystander report"
                    className="h-28 w-full object-cover"
                  />
                </div>
              )}

              {/* Bedrock Clinical Triage */}
              <div className="mt-3 border-t border-amber-500/15 pt-3">
                <div className="font-mono text-[10px] font-semibold text-amber-300">
                  BEDROCK CLINICAL TRIAGE
                </div>
                <p className="mt-1 text-xs leading-relaxed text-stone-300">
                  {selectedIncident.triage.rationale}
                </p>
                <ul className="mt-2 space-y-1 font-mono text-[10.5px] text-stone-400">
                  {selectedIncident.triage.checklist.map((item, idx) => (
                    <li key={idx}>0{idx + 1}. {item}</li>
                  ))}
                </ul>
              </div>

              {/* HQ / Ward Dispatch Controls */}
              {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
                <div className="mt-3 space-y-2 border-t border-amber-500/15 pt-3 font-mono text-[11px]">
                  <div className="text-[10px] font-semibold text-amber-300">
                    ASSIGN RESPONDER & CAMP
                  </div>
                  <select
                    value={selectedVolunteerId}
                    onChange={(e) => setSelectedVolunteerId(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-[#0d0a08] px-2.5 py-1.5 text-[11px] focus:border-amber-400 focus:outline-none"
                  >
                    {nearest.volunteers.map((v) => (
                      <option key={v.userId} value={v.userId}>
                        {v.name} — {v.distanceM}m ({v.etaMin}m ETA)
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedShelterId}
                    onChange={(e) => setSelectedShelterId(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-[#0d0a08] px-2.5 py-1.5 text-[11px] focus:border-amber-400 focus:outline-none"
                  >
                    <option value="">No Camp Order</option>
                    {nearest.shelters.map((s) => (
                      <option key={s.shelterId} value={s.shelterId}>
                        {s.name} ({s.distanceM}m)
                      </option>
                    ))}
                  </select>
                  <input
                    value={reliefItemsText}
                    onChange={(e) => setReliefItemsText(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-[#0d0a08] px-2.5 py-1.5 text-[11px] focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    onClick={handleAssign}
                    className="w-full rounded-xl border border-amber-400/60 bg-amber-500/20 py-2 font-semibold text-amber-200 transition hover:bg-amber-500/30"
                  >
                    Assign & Notify Camp
                  </button>
                </div>
              )}

              {/* Camp Desk Handoff */}
              {(adminUser.adminTier === "CAMP" || adminUser.adminTier === "HQ") &&
                selectedIncident.targetShelterId && (
                  <div className="mt-3 space-y-2 border-t border-amber-500/15 pt-3 font-mono text-[10px]">
                    <div className="text-amber-300">
                      CAMP HANDOFF ({selectedIncident.campStatus})
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(["PREPARING", "HANDED_OVER", "ARRIVED"] as CampStatus[]).map((st) => (
                        <button
                          key={st}
                          onClick={() => handleCampStatus(st)}
                          className="rounded-lg border border-amber-500/35 bg-amber-500/10 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25"
                        >
                          {st.replace("_", " ")}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {adminUser.adminTier !== "HQ" && (
                <button
                  onClick={handleRequestBackup}
                  className="mt-3 w-full rounded-xl border border-red-500/45 bg-red-500/15 py-2 font-mono text-[10.5px] font-semibold text-red-200"
                >
                  Request HQ Backup
                </button>
              )}

              {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
                <button
                  onClick={async () => {
                    await api.checkins.trigger(selectedIncident.zoneId);
                    await refreshAll();
                  }}
                  className="mt-2 w-full rounded-xl border border-amber-500/35 bg-amber-500/10 py-2 font-mono text-[10.5px] font-semibold text-amber-200 hover:bg-amber-500/20"
                >
                  Trigger Senior Check-In ({selectedIncident.zoneName})
                </button>
              )}
            </>
          ) : (
            inspectedZone && (
              <>
                <div className="border-b border-amber-500/15 pb-3">
                  <span className="rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                    WARD // {inspectedZone.wardCode}
                  </span>
                  <h3 className="mt-2 text-lg font-bold text-stone-100">{inspectedZone.name}</h3>
                  <p className="font-mono text-[11px] text-stone-400">
                    Select any incident node on the Bezier tree or 2D map to dispatch.
                  </p>
                </div>

                <div className="my-3 rounded-xl border border-amber-500/20 bg-black/35 p-3">
                  <div className="flex items-center justify-between font-mono text-[10px] text-stone-400">
                    <span>6-HOUR THERMAL DROP</span>
                    <span className="text-red-400">{inspectedZone.deltaT6h}°C</span>
                  </div>
                  <div className="mt-2 flex items-end justify-between">
                    <div className="font-mono text-2xl font-bold text-amber-300">
                      {inspectedZone.tempC}°C
                    </div>
                    <DotMatrixChart
                      values={inspectedZone.tempHistory6h}
                      accent={inspectedZone.riskLevel === "CRITICAL" ? "red" : "gold"}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="rounded-xl border border-stone-800/90 bg-black/25 p-2.5">
                    <div className="text-base font-bold text-stone-100">
                      {inspectedZone.visibilityM}m
                    </div>
                    <div className="text-[10px] text-stone-400">Visibility</div>
                  </div>
                  <div className="rounded-xl border border-stone-800/90 bg-black/25 p-2.5">
                    <div className="text-base font-bold text-red-400">
                      {inspectedZone.activeIncidentCount}
                    </div>
                    <div className="text-[10px] text-stone-400">Active Incidents</div>
                  </div>
                </div>

                {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
                  <button
                    onClick={async () => {
                      await api.checkins.trigger(inspectedZone.zoneId);
                      await refreshAll();
                    }}
                    className="mt-3 w-full rounded-xl border border-amber-500/40 bg-amber-500/15 py-2 font-mono text-[10.5px] font-semibold text-amber-200 hover:bg-amber-500/25"
                  >
                    Trigger Ward Senior Check-In
                  </button>
                )}
              </>
            )
          )}
        </aside>
      )}

      {/* HQ COLD-SNAP SIMULATOR MODAL */}
      {simOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="fp-glass w-full max-w-md rounded-2xl p-5 font-mono">
            <div className="text-xs font-bold tracking-wider text-amber-300">
              COLD-SNAP & FOG SIMULATOR
            </div>
            <p className="mt-1.5 font-sans text-xs text-stone-300">
              Injects an 11.4°C overnight temperature plunge and 90m dense fog across a Delhi ward.
            </p>
            <select
              value={simZoneId}
              onChange={(e) => setSimZoneId(e.target.value)}
              className="mt-4 w-full rounded-xl border border-stone-700 bg-[#0d0a08] px-3 py-2 text-xs text-stone-100"
            >
              {zones.map((z) => (
                <option key={z.zoneId} value={z.zoneId}>
                  {z.wardCode} · {z.name} ({z.tempC}°C)
                </option>
              ))}
            </select>
            <div className="mt-4 flex gap-2 text-xs">
              <button
                onClick={triggerColdSnap}
                className="flex-1 rounded-xl border border-red-500/60 bg-red-600/30 py-2 font-semibold text-red-200 hover:bg-red-600/45"
              >
                Inject -11.4°C Drop
              </button>
              <button
                onClick={resetDemo}
                className="rounded-xl border border-stone-700 px-3 py-2 text-stone-300 hover:text-white"
              >
                Reset
              </button>
              <button
                onClick={() => setSimOpen(false)}
                className="rounded-xl border border-stone-700 px-3 py-2 text-stone-400 hover:text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
