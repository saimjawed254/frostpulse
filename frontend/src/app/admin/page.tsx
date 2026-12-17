"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Radio,
  RotateCcw,
  Shield,
  Zap,
} from "lucide-react";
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
      () => {
        refreshAll();
      },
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
    const updated = await api.incidents.updateCampStatus(selectedIncident.incidentId, {
      campStatus,
    });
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
    <div className="flex h-screen flex-col overflow-hidden bg-[#050914] text-slate-100">
      {/* Top Command Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/90 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span className="text-base font-bold tracking-tight text-white">FrostPulse</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
            <Radio className="h-3 w-3" /> Live
          </span>
          <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-300">
            Tier: {adminUser.adminTier || "HQ"}
            {adminUser.scopeId ? ` (${adminUser.scopeId})` : " (All City)"}
          </span>
        </div>

        {/* 4-KPI Strip */}
        <div className="hidden items-center gap-5 text-xs xl:flex">
          <div>
            <span className="text-slate-400">Active Incidents: </span>
            <strong className="text-rose-400">{incidents.length}</strong>
          </div>
          <div>
            <span className="text-slate-400">Critical Wards: </span>
            <strong className="text-amber-400">{criticalCount}</strong>
          </div>
          <div>
            <span className="text-slate-400">Volunteers Ready: </span>
            <strong className="text-emerald-400">{readyVolunteers}</strong>
          </div>
        </div>

        {/* Scope & Judge Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Admin Scope Preview"
            value={`${adminUser.adminTier || "HQ"}:${adminUser.scopeId || ""}`}
            onChange={(e) => {
              const [tier, id] = e.target.value.split(":");
              switchScope(tier as AdminTier, id || null);
            }}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="HQ:">HQ Scope (All City)</option>
            <option value="WARD:zone_jahangirpuri">Ward Scope: Jahangirpuri</option>
            <option value="WARD:zone_kashmere_gate">Ward Scope: Kashmere Gate</option>
            <option value="CAMP:shl_01">Camp Desk: Rain Basera #14</option>
          </select>

          {adminUser.adminTier === "HQ" && (
            <button
              onClick={() => setSimOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
            >
              <Zap className="h-3.5 w-3.5" /> Cold-Snap Simulator
            </button>
          )}
          <button
            onClick={() => router.push("/app")}
            className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Switch to Mobile PWA
          </button>
        </div>
      </header>

      {/* Main 3-Column Cockpit */}
      <div className="grid flex-1 grid-cols-1 gap-3 overflow-hidden p-3 lg:grid-cols-12">
        {/* Left Feed: Incidents & Ward Telemetry */}
        <aside className="flex flex-col gap-2 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/50 p-3 lg:col-span-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Active Queue ({incidents.length})
          </h2>
          {incidents.map((inc) => {
            const inScope = isInJurisdiction(
              { zoneId: inc.zoneId, targetShelterId: inc.targetShelterId ?? undefined },
              adminUser
            );
            return (
              <button
                key={inc.incidentId}
                disabled={!inScope}
                onClick={() => openIncident(inc)}
                className={`rounded-xl border p-3 text-left transition ${
                  !inScope
                    ? "cursor-not-allowed border-slate-800/60 bg-slate-950/40 opacity-40"
                    : selectedIncident?.incidentId === inc.incidentId
                    ? "border-cyan-500 bg-slate-800/90"
                    : "border-slate-800 bg-slate-950/80 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    [{inc.type}] {inc.reporterName}
                  </span>
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                    {inc.triage.severityScore}/10
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                  <span>{inc.zoneName}</span>
                  <span>{inc.status}</span>
                </div>
                {inc.campStatus !== "NONE" && (
                  <div className="mt-1 text-[10px] text-purple-300">
                    Camp: {inc.targetShelterName} ({inc.campStatus})
                  </div>
                )}
              </button>
            );
          })}

          <h2 className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Mohalla Grid ({zones.length})
          </h2>
          <div className="space-y-1.5">
            {zones.map((z) => {
              const inScope =
                adminUser.adminTier === "CAMP"
                  ? shelters.some((s) => s.shelterId === adminUser.scopeId && s.zoneId === z.zoneId)
                  : isInJurisdiction({ zoneId: z.zoneId }, adminUser);
              return (
                <div
                  key={z.zoneId}
                  className={`flex items-center justify-between rounded-lg border border-slate-800/80 px-2.5 py-1.5 text-xs ${
                    inScope ? "bg-slate-950/80" : "opacity-35"
                  }`}
                >
                  <div>
                    <div className="font-medium text-slate-200">{z.name}</div>
                    <div className="text-[10px] text-slate-400">
                      ΔT {z.deltaT6h}°C · Fog {z.visibilityM}m
                    </div>
                  </div>
                  <span
                    className={`font-bold ${
                      z.riskLevel === "CRITICAL"
                        ? "text-rose-400"
                        : z.riskLevel === "WATCH"
                        ? "text-amber-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {z.tempC}°C
                  </span>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Center Interactive Map */}
        <section className="relative overflow-hidden lg:col-span-6">
          <DelhiTacticalMap
            adminUser={adminUser}
            zones={zones}
            shelters={shelters}
            volunteers={volunteers}
            members={members}
            incidents={incidents}
            selectedIncidentId={selectedIncident?.incidentId ?? null}
            onSelectIncident={openIncident}
            onSelectZone={() => {}}
            onSelectShelter={() => {}}
          />
          {adminUser.adminTier !== "HQ" && (
            <div className="pointer-events-none absolute bottom-3 left-3 z-[500] flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/90 px-3 py-1.5 text-[11px] text-slate-300">
              <EyeOff className="h-3.5 w-3.5 text-slate-400" />
              Outside jurisdiction is visible in grayscale (read-only)
            </div>
          )}
        </section>

        {/* Right Dispatch & Camp Handoff Drawer */}
        <aside className="overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/50 p-4 lg:col-span-3">
          {!selectedIncident ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
              <Shield className="mb-2 h-8 w-8 text-slate-700" />
              Select an active incident inside your jurisdiction to dispatch responders or manage camp handoff.
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-cyan-400">
                    {selectedIncident.type} · {selectedIncident.status}
                  </span>
                  <span className="rounded bg-rose-500/20 px-2 py-0.5 text-xs font-bold text-rose-300">
                    Severity {selectedIncident.triage.severityScore}/10
                  </span>
                </div>
                <h3 className="mt-1 text-base font-bold text-white">
                  {selectedIncident.reporterName}
                </h3>
                <p className="mt-1 text-xs text-slate-400">{selectedIncident.triage.rationale}</p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Activity className="h-3.5 w-3.5 text-cyan-400" /> Bedrock Responder Checklist
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs text-slate-400">
                  {selectedIncident.triage.checklist.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              {/* HQ / Ward Dispatch Controls */}
              {(adminUser.adminTier === "HQ" || adminUser.adminTier === "WARD") && (
                <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-xs font-semibold text-slate-200">
                    1-Click Assign Volunteer & Camp Order
                  </div>
                  <select
                    value={selectedVolunteerId}
                    onChange={(e) => setSelectedVolunteerId(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs"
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
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs"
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
                    placeholder="Relief items (comma-separated)"
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs"
                  />
                  <button
                    onClick={handleAssign}
                    className="w-full rounded-lg bg-cyan-600 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                  >
                    Assign Responder & Notify Camp
                  </button>
                </div>
              )}

              {/* Camp Desk Handoff Controls */}
              {(adminUser.adminTier === "CAMP" || adminUser.adminTier === "HQ") &&
                selectedIncident.targetShelterId && (
                  <div className="space-y-2 rounded-lg border border-purple-500/30 bg-purple-950/20 p-3">
                    <div className="text-xs font-semibold text-purple-200">
                      Camp Desk Handoff ({selectedIncident.campStatus})
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(["PREPARING", "HANDED_OVER", "ARRIVED"] as CampStatus[]).map((st) => (
                        <button
                          key={st}
                          onClick={() => handleCampStatus(st)}
                          className="rounded border border-purple-500/40 bg-purple-900/40 px-2 py-1.5 text-[10px] font-semibold text-purple-100 hover:bg-purple-800/60"
                        >
                          {st.replace("_", " ")}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {/* Ward/Camp Request HQ Backup */}
              {adminUser.adminTier !== "HQ" && (
                <button
                  onClick={handleRequestBackup}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 py-2 text-xs font-semibold text-amber-300"
                >
                  <AlertTriangle className="h-3.5 w-3.5" /> Request HQ Cross-Ward Backup
                </button>
              )}

              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">Timeline</div>
                {selectedIncident.timeline.map((t, i) => (
                  <div key={i} className="flex items-start gap-2 text-[11px] text-slate-400">
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                    <span>
                      <strong className="text-slate-200">{t.event}:</strong> {t.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* HQ Cold-Snap Simulator Modal */}
      {simOpen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-base font-bold text-white">Cold-Snap & Fog Simulator</h2>
            <p className="mt-1 text-xs text-slate-400">
              Injects an 11.4°C overnight temperature drop and 90m dense fog into the live pipeline.
            </p>
            <select
              value={simZoneId}
              onChange={(e) => setSimZoneId(e.target.value)}
              className="mt-4 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            >
              {zones.map((z) => (
                <option key={z.zoneId} value={z.zoneId}>
                  {z.name} ({z.wardCode}) — Currently {z.tempC}°C
                </option>
              ))}
            </select>
            <div className="mt-4 flex gap-2">
              <button
                onClick={triggerColdSnap}
                className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Trigger -11.4°C Drop
              </button>
              <button
                onClick={resetDemo}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
              <button
                onClick={() => setSimOpen(false)}
                className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-400"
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
