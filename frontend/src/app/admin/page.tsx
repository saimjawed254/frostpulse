"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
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

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values.length) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * 52;
      const y = 16 - ((v - min) / span) * 14;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width="54" height="18" className="shrink-0 overflow-visible">
      <polyline fill="none" stroke={color} strokeWidth="1.4" points={pts} />
    </svg>
  );
}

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
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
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

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#02050c] text-slate-100">
      {/* FULL-PAGE 2D DELHI MAP LAYER */}
      <div className="fixed inset-0 z-0">
        <DelhiTacticalMap
          adminUser={adminUser}
          zones={zones}
          shelters={shelters}
          volunteers={volunteers}
          members={members}
          incidents={incidents}
          selectedIncidentId={selectedIncident?.incidentId ?? null}
          onSelectIncident={openIncident}
          onSelectZone={(z) => setSimZoneId(z.zoneId)}
          onSelectShelter={() => {}}
        />
      </div>

      {/* TOP FLOATING FROSTED-GLASS TELEMETRY BAR */}
      <header className="fp-glass fixed left-3 right-3 top-3 z-30 flex flex-wrap items-center justify-between gap-3 px-4 py-2">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 bg-cyan-400" />
            <span className="font-mono text-xs font-bold tracking-widest text-white">
              FROSTPULSE // NCT DELHI
            </span>
          </div>
          <span className="border-l border-slate-700/80 pl-3 font-mono text-[10px] tracking-wider text-cyan-300">
            SCOPE: {adminUser.adminTier || "HQ"}
            {adminUser.scopeId ? ` [${adminUser.scopeId}]` : " [ALL WARDS]"}
          </span>
        </div>

        {/* Pure Tabular Telemetry Strip (zero decorative icons) */}
        <div className="hidden items-center gap-6 font-mono text-[11px] lg:flex">
          <div>
            <span className="text-slate-400">SOS/ACTIVE </span>
            <span className="font-bold text-rose-400">{String(incidents.length).padStart(2, "0")}</span>
          </div>
          <div>
            <span className="text-slate-400">CRITICAL WARDS </span>
            <span className="font-bold text-amber-400">{String(criticalCount).padStart(2, "0")}</span>
          </div>
          <div>
            <span className="text-slate-400">UNITS READY </span>
            <span className="font-bold text-emerald-400">{String(readyVolunteers).padStart(2, "0")}</span>
          </div>
          <div>
            <span className="text-slate-400">SUB-WARDS </span>
            <span className="font-bold text-cyan-300">290</span>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <select
            aria-label="Jurisdiction Scope"
            value={`${adminUser.adminTier || "HQ"}:${adminUser.scopeId || ""}`}
            onChange={(e) => {
              const [tier, id] = e.target.value.split(":");
              switchScope(tier as AdminTier, id || null);
            }}
            className="border border-cyan-500/30 bg-[#030814]/90 px-2.5 py-1 text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="HQ:">HQ // ALL DELHI</option>
            <option value="WARD:zone_jahangirpuri">WARD // JAHANGIRPURI</option>
            <option value="WARD:zone_kashmere_gate">WARD // KASHMERE GATE</option>
            <option value="CAMP:shl_01">CAMP // RAIN BASERA #14</option>
          </select>

          {adminUser.adminTier === "HQ" && (
            <button
              onClick={() => setSimOpen(true)}
              className="border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-300 transition hover:bg-amber-500/25"
            >
              COLD-SNAP SIM
            </button>
          )}
          <button
            onClick={() => router.push("/app")}
            className="border border-slate-700 bg-slate-900/60 px-2.5 py-1 text-slate-300 transition hover:border-cyan-500/50 hover:text-white"
          >
            MOBILE PWA
          </button>
        </div>
      </header>

      {/* LEFT FLOATING FROSTED-GLASS TELEMETRY RAIL */}
      <aside className="fp-glass fp-hud-corners fixed bottom-16 left-3 top-16 z-20 flex w-[300px] flex-col overflow-hidden">
        <div className="flex border-b border-cyan-500/20 font-mono text-[10px] font-semibold tracking-wider">
          <button
            onClick={() => setLeftTab("INCIDENTS")}
            className={`flex-1 py-2 transition ${
              leftTab === "INCIDENTS"
                ? "border-b-2 border-cyan-400 bg-cyan-500/10 text-cyan-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            QUEUE ({incidents.length})
          </button>
          <button
            onClick={() => setLeftTab("WARDS")}
            className={`flex-1 py-2 transition ${
              leftTab === "WARDS"
                ? "border-b-2 border-cyan-400 bg-cyan-500/10 text-cyan-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            ZONES ({zones.length})
          </button>
        </div>

        <div className="fp-scroll flex-1 overflow-y-auto divide-y divide-slate-800/70">
          {leftTab === "INCIDENTS" ? (
            incidents.map((inc) => {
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
                      ? "bg-cyan-500/15"
                      : "hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span
                      className={
                        inc.type === "SOS"
                          ? "font-bold text-rose-400"
                          : inc.type === "UNHOUSED"
                          ? "font-bold text-cyan-300"
                          : "font-bold text-amber-300"
                      }
                    >
                      {inc.type} // {inc.incidentId.toUpperCase()}
                    </span>
                    <span className="text-slate-300">SEV {inc.triage.severityScore}/10</span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-100">{inc.reporterName}</div>
                  <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
                    <span>{inc.zoneName}</span>
                    <span>{inc.status}</span>
                  </div>
                  {inc.campStatus !== "NONE" && (
                    <div className="mt-1 font-mono text-[10px] text-purple-300">
                      CAMP: {inc.campStatus}
                    </div>
                  )}
                </button>
              );
            })
          ) : (
            zones.map((z) => {
              const inScope =
                adminUser.adminTier === "CAMP"
                  ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                  : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
              const color =
                z.riskLevel === "CRITICAL"
                  ? "#ef4444"
                  : z.riskLevel === "WATCH"
                  ? "#f59e0b"
                  : "#10b981";
              return (
                <div
                  key={z.zoneId}
                  className={`flex items-center justify-between px-3.5 py-2 ${
                    inScope ? "" : "opacity-30"
                  }`}
                >
                  <div>
                    <div className="font-mono text-[11px] font-semibold text-slate-200">
                      {z.wardCode} · {z.name}
                    </div>
                    <div className="font-mono text-[10px] text-slate-400">
                      ΔT {z.deltaT6h}°C · FOG {z.visibilityM}m
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Sparkline values={z.tempHistory6h} color={color} />
                    <span className="font-mono text-xs font-bold" style={{ color }}>
                      {z.tempC}°
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT FLOATING FROSTED-GLASS DISPATCH CONSOLE (Opens cleanly on selection) */}
      {selectedIncident && (
        <aside className="fp-glass fp-hud-corners fp-scroll fixed bottom-16 right-3 top-16 z-20 flex w-[340px] flex-col overflow-y-auto p-4">
          <div className="flex items-start justify-between border-b border-slate-800 pb-3">
            <div>
              <div className="font-mono text-[10px] font-bold tracking-wider text-cyan-400">
                {selectedIncident.type} // {selectedIncident.status}
              </div>
              <h3 className="mt-1 text-base font-bold text-white">
                {selectedIncident.reporterName}
              </h3>
            </div>
            <button
              onClick={() => setSelectedIncident(null)}
              className="p-1 text-slate-400 hover:text-white"
              aria-label="Close Dispatch Console"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="border-b border-slate-800/80 py-3">
            <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
              <span>BEDROCK CLINICAL TRIAGE</span>
              <span className="font-bold text-rose-400">
                SEVERITY {selectedIncident.triage.severityScore}/10
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              {selectedIncident.triage.rationale}
            </p>
            <ul className="mt-2 space-y-1 font-mono text-[10.5px] text-slate-400">
              {selectedIncident.triage.checklist.map((item, idx) => (
                <li key={idx}>0{idx + 1}. {item}</li>
              ))}
            </ul>
          </div>

          {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
            <div className="space-y-2 border-b border-slate-800/80 py-3 font-mono text-[11px]">
              <div className="text-[10px] font-semibold tracking-wider text-cyan-300">
                RESPONDER & CAMP DISPATCH
              </div>
              <select
                value={selectedVolunteerId}
                onChange={(e) => setSelectedVolunteerId(e.target.value)}
                className="w-full border border-slate-700 bg-[#030814]/90 px-2.5 py-1.5 text-[11px] focus:border-cyan-400 focus:outline-none"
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
                className="w-full border border-slate-700 bg-[#030814]/90 px-2.5 py-1.5 text-[11px] focus:border-cyan-400 focus:outline-none"
              >
                <option value="">No Camp Relief Order</option>
                {nearest.shelters.map((s) => (
                  <option key={s.shelterId} value={s.shelterId}>
                    {s.name} ({s.distanceM}m)
                  </option>
                ))}
              </select>
              <input
                value={reliefItemsText}
                onChange={(e) => setReliefItemsText(e.target.value)}
                placeholder="Relief items..."
                className="w-full border border-slate-700 bg-[#030814]/90 px-2.5 py-1.5 text-[11px] focus:border-cyan-400 focus:outline-none"
              />
              <button
                onClick={handleAssign}
                className="w-full border border-cyan-400/60 bg-cyan-500/20 py-2 font-semibold text-cyan-200 transition hover:bg-cyan-500/30"
              >
                ASSIGN & DISPATCH
              </button>
            </div>
          )}

          {(adminUser.adminTier === "CAMP" || adminUser.adminTier === "HQ") &&
            selectedIncident.targetShelterId && (
              <div className="space-y-2 border-b border-slate-800/80 py-3 font-mono text-[10px]">
                <div className="text-purple-300">
                  CAMP HANDOFF // {selectedIncident.campStatus}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["PREPARING", "HANDED_OVER", "ARRIVED"] as CampStatus[]).map((st) => (
                    <button
                      key={st}
                      onClick={() => handleCampStatus(st)}
                      className="border border-purple-400/40 bg-purple-500/15 py-1.5 font-semibold text-purple-200 hover:bg-purple-500/25"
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
              className="mt-3 w-full border border-amber-500/50 bg-amber-500/15 py-2 font-mono text-[10.5px] font-semibold text-amber-300"
            >
              REQUEST HQ CROSS-WARD BACKUP
            </button>
          )}

          <div className="pt-3 font-mono text-[10px]">
            <div className="mb-1.5 text-slate-400">EXECUTION TIMELINE</div>
            <div className="space-y-1.5 text-slate-300">
              {selectedIncident.timeline.map((t, i) => (
                <div key={i} className="border-l border-cyan-500/40 pl-2">
                  <div className="font-semibold text-cyan-200">{t.event}</div>
                  <div className="text-slate-400">{t.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      )}

      {/* HQ COLD-SNAP SIMULATOR MODAL (Frosted Glass) */}
      {simOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="fp-glass fp-hud-corners w-full max-w-md p-5 font-mono">
            <div className="text-xs font-bold tracking-wider text-amber-300">
              WEATHER OVERRIDE // COLD-SNAP SIMULATOR
            </div>
            <p className="mt-1.5 font-sans text-xs text-slate-300">
              Simulates an 11.4°C drop and 90m dense fog across the selected NCT Delhi ward.
            </p>
            <select
              value={simZoneId}
              onChange={(e) => setSimZoneId(e.target.value)}
              className="mt-4 w-full border border-slate-700 bg-[#030814]/90 px-3 py-2 text-xs text-slate-100"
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
                className="flex-1 border border-rose-500/60 bg-rose-600/30 py-2 font-semibold text-rose-200 hover:bg-rose-600/45"
              >
                INJECT -11.4°C DROP
              </button>
              <button
                onClick={resetDemo}
                className="border border-slate-700 px-3 py-2 text-slate-300 hover:text-white"
              >
                RESET
              </button>
              <button
                onClick={() => setSimOpen(false)}
                className="border border-slate-700 px-3 py-2 text-slate-400 hover:text-white"
              >
                CLOSE
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
