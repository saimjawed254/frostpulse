"use client";

import { useMemo, useState } from "react";
import {
  lowPolySosGemSvg,
  lowPolyUnhousedSvg,
  lowPolyVanSvg,
} from "@/lib/lowPolyMarkers";
import type { Incident } from "@/types/frostpulse";

interface ServicesLogModalProps {
  incidents: Incident[];
  busy: boolean;
  onClose: () => void;
  onLocateIncident: (inc: Incident) => void;
  canMarkCompleted: (incident: Incident) => boolean;
  onMarkCompleted: (incidentId: string) => void;
}

type LogTab = "ALL" | "ONGOING" | "COMPLETED" | "CAMPS";

function humanStatus(inc: Incident): { label: string; bg: string; text: string } {
  if (inc.status === "RESOLVED") {
    return { label: "Completed", bg: "rgba(52, 199, 89, 0.20)", text: "#86efac" };
  }
  if (inc.campStatus === "HANDED_OVER" || inc.campStatus === "ARRIVED") {
    return { label: "Camp Handed Over", bg: "rgba(56, 189, 248, 0.20)", text: "#bae6fd" };
  }
  if (inc.status === "EN_ROUTE") {
    return { label: "Driver En Route", bg: "rgba(249, 115, 22, 0.22)", text: "#fdba74" };
  }
  if (inc.status === "DISPATCHED") {
    return { label: "Dispatched", bg: "rgba(251, 191, 36, 0.20)", text: "#fde68a" };
  }
  if (inc.status === "ESCALATED_2KM") {
    return { label: "2km Escalated", bg: "rgba(239, 68, 68, 0.24)", text: "#fecaca" };
  }
  if (inc.status === "RINGING_500M") {
    return { label: "Ringing 500m", bg: "rgba(239, 68, 68, 0.24)", text: "#fecaca" };
  }
  return { label: "Queued", bg: "rgba(255, 255, 255, 0.12)", text: "#e2e8f0" };
}

function progressStep(inc: Incident): number {
  if (inc.status === "RESOLVED") return 3;
  if (inc.assignedVolunteer || inc.status === "EN_ROUTE" || inc.status === "DISPATCHED") return 2;
  return 1;
}

export default function ServicesLogModal({
  incidents,
  busy,
  onClose,
  onLocateIncident,
  canMarkCompleted,
  onMarkCompleted,
}: ServicesLogModalProps) {
  const [tab, setTab] = useState<LogTab>("ALL");
  const [selectedId, setSelectedId] = useState<string>(incidents[0]?.incidentId ?? "");

  const ongoing = useMemo(() => incidents.filter((i) => i.status !== "RESOLVED" && i.status !== "DECLINED"), [incidents]);
  const completed = useMemo(() => incidents.filter((i) => i.status === "RESOLVED"), [incidents]);
  const withCamps = useMemo(() => incidents.filter((i) => Boolean(i.targetShelterId)), [incidents]);

  const filtered = useMemo(() => {
    if (tab === "ONGOING") return ongoing;
    if (tab === "COMPLETED") return completed;
    if (tab === "CAMPS") return withCamps;
    return incidents;
  }, [tab, incidents, ongoing, completed, withCamps]);

  const active = filtered.find((i) => i.incidentId === selectedId) ?? filtered[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020815]/80 p-5 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        style={{
          background:
            "radial-gradient(circle at 14% 12%, rgba(251, 191, 36, 0.11), transparent 40%), radial-gradient(circle at 86% 18%, rgba(56, 189, 248, 0.10), transparent 46%), rgba(6, 17, 36, 0.88)",
          boxShadow: "0 28px 80px rgba(0, 0, 0, 0.65)",
        }}
        className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-[26px] p-6 backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Filter Strip */}
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-4 pb-4">
          <div>
            <p className="text-[11px] font-light tracking-wide text-amber-200/80 uppercase">
              Dispatch & Relief Audit
            </p>
            <h3 className="mt-0.5 text-xl font-light tracking-tight text-white">
              Ongoing & Completed Services Log
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "ALL", label: `All (${incidents.length})` },
                { id: "ONGOING", label: `Ongoing (${ongoing.length})` },
                { id: "CAMPS", label: `Camp Handoffs (${withCamps.length})` },
                { id: "COMPLETED", label: `Completed (${completed.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-normal transition ${
                  tab === item.id
                    ? "bg-white/15 text-white"
                    : "bg-white/[0.04] text-white/60 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              className="ml-1 rounded-full bg-white/[0.08] px-4 py-1.5 text-xs font-normal text-white/85 hover:bg-white/15"
            >
              Close
            </button>
          </div>
        </div>

        {/* 8 + 4 Split Operations View (Left: Operations Cards | Right: Live Execution Inspector) */}
        <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
          {/* Left Operations List */}
          <div className="fp-scroll col-span-12 min-h-0 space-y-2.5 overflow-y-auto pr-1 lg:col-span-7">
            {filtered.length === 0 ? (
              <div className="fp-subcard flex h-44 items-center justify-center rounded-2xl text-xs font-light text-white/50">
                No service operations in this view.
              </div>
            ) : (
              filtered.map((inc) => {
                const st = humanStatus(inc);
                const step = progressStep(inc);
                const isSel = active?.incidentId === inc.incidentId;
                const iconHtml = inc.assignedVolunteer
                  ? lowPolyVanSvg(true, inc.status !== "RESOLVED")
                  : inc.type === "UNHOUSED"
                    ? lowPolyUnhousedSvg(true)
                    : lowPolySosGemSvg(true);

                return (
                  <button
                    key={inc.incidentId}
                    type="button"
                    onClick={() => setSelectedId(inc.incidentId)}
                    style={
                      isSel
                        ? {
                            background:
                              "linear-gradient(135deg, rgba(251, 191, 36, 0.16), rgba(14, 28, 52, 0.72))",
                            boxShadow: "0 12px 30px rgba(0, 0, 0, 0.35)",
                          }
                        : undefined
                    }
                    className={`w-full rounded-2xl p-4 text-left transition ${
                      isSel ? "" : "fp-subcard hover:bg-white/[0.08]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]"
                          dangerouslySetInnerHTML={{ __html: iconHtml }}
                        />
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-medium text-white">
                            {inc.reporterName} · {inc.zoneName}
                          </h4>
                          <p className="mt-0.5 truncate text-xs font-light text-white/60">
                            {inc.assignedVolunteer?.name ?? "Awaiting volunteer assignment"}
                            {inc.assignedVolunteer?.distanceM != null ? ` · ${inc.assignedVolunteer.distanceM}m` : ""}
                            {inc.assignedVolunteer?.etaMin != null ? ` · ${inc.assignedVolunteer.etaMin}m estimated ETA` : ""}
                            {inc.targetShelterName ? ` → ${inc.targetShelterName}` : ""}
                          </p>
                        </div>
                      </div>

                      <span
                        style={{ backgroundColor: st.bg, color: st.text }}
                        className="shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium"
                      >
                        {st.label}
                      </span>
                    </div>

                    {/* Clean 3-Step Visual Progress Rail */}
                    <div className="mt-3.5 flex items-center gap-2 text-[10px] font-light text-white/50">
                      <span className={step >= 1 ? "text-white/85" : ""}>Reported</span>
                      <span className={`h-[1.5px] flex-1 rounded-full ${step >= 2 ? "bg-amber-300/75" : "bg-white/10"}`} />
                      <span className={step >= 2 ? "text-amber-200" : ""}>Dispatched</span>
                      <span className={`h-[1.5px] flex-1 rounded-full ${step >= 3 ? "bg-emerald-400/80" : "bg-white/10"}`} />
                      <span className={step >= 3 ? "text-emerald-300" : ""}>Completed</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Execution Timeline Inspector */}
          <div
            style={{
              background:
                "linear-gradient(160deg, rgba(251, 191, 36, 0.08) 0%, rgba(16, 28, 48, 0.72) 55%)",
            }}
            className="col-span-12 flex min-h-0 flex-col justify-between rounded-2xl p-5 backdrop-blur-md lg:col-span-5"
          >
            {active ? (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto fp-scroll pr-1">
                  <div className="flex items-center justify-between text-xs font-light text-white/55">
                    <span>Execution Inspector</span>
                    <span>{active.type === "UNHOUSED" ? "Tier-2 Outreach" : `Severity ${active.triage.severityScore}/10`}</span>
                  </div>

                  <h4 className="mt-1.5 text-lg font-light text-white">
                    {active.reporterName} · {active.zoneName}
                  </h4>
                  <p className="mt-1 text-xs font-light text-white/65">
                    {active.triage.rationale}
                  </p>

                  {/* Relief Kit & Shelter Assignment Summary */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-white/[0.045] p-3">
                      <p className="text-[10px] font-light text-white/50">Assigned Unit</p>
                      <p className="mt-0.5 truncate text-xs font-medium text-white">
                        {active.assignedVolunteer?.name ?? "Unassigned"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white/[0.045] p-3">
                      <p className="text-[10px] font-light text-white/50">Target Camp</p>
                      <p className="mt-0.5 truncate text-xs font-medium text-white">
                        {active.targetShelterName ?? "None routed"}
                      </p>
                    </div>
                  </div>

                  {active.reliefItems && active.reliefItems.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {active.reliefItems.map((item) => (
                        <span
                          key={item}
                          className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[10.5px] font-light text-amber-100"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Vertical Stepped Execution Timeline */}
                  <div className="mt-5">
                    <p className="mb-2.5 text-[11px] font-normal text-white/65">
                      Step Functions & Field Timeline
                    </p>
                    <div className="space-y-3 border-l border-white/15 pl-3.5">
                      {active.timeline.map((stepItem, i) => (
                        <div key={i} className="relative">
                          <span className="absolute -left-[19px] top-1.5 h-2 w-2 rounded-full bg-amber-300" />
                          <p className="text-[11px] font-medium text-white/90">
                            {stepItem.event.replace(/_/g, " ")}
                          </p>
                          <p className="text-[11px] font-light text-white/60">
                            {stepItem.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="mt-4 flex shrink-0 gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => onLocateIncident(active)}
                    className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-normal text-white hover:bg-white/20"
                  >
                    Locate on Map
                  </button>
                  {canMarkCompleted(active) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onMarkCompleted(active.incidentId)}
                      className="flex-1 rounded-xl bg-emerald-400/90 py-2 text-xs font-medium text-slate-950 transition hover:bg-emerald-300"
                    >
                      Mark Completed
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs font-light text-white/50">
                Select any service row to inspect its full timeline.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
