"use client";

import { useMemo, useState } from "react";
import {
  lowPolyClinicSvg,
  lowPolyShelterSvg,
  lowPolyUnhousedSvg,
} from "@/lib/lowPolyMarkers";
import type { Shelter, Zone } from "@/types/frostpulse";

interface ShelterCapacityModalProps {
  shelters: Shelter[];
  zones: Zone[];
  onClose: () => void;
  onLocateShelter: (shelter: Shelter) => void;
}

type ShelterFilter = "ALL" | "SHELTER" | "RELIEF_CAMP" | "CLINIC" | "NEAR_FULL";

const HUMAN_TYPE_LABEL: Record<Shelter["type"], string> = {
  SHELTER: "Night Shelter",
  RELIEF_CAMP: "Relief Tent",
  CLINIC: "24×7 Clinic",
};

export default function ShelterCapacityModal({
  shelters,
  zones,
  onClose,
  onLocateShelter,
}: ShelterCapacityModalProps) {
  const [filter, setFilter] = useState<ShelterFilter>("ALL");
  const [query, setQuery] = useState("");

  const totalOpenBeds = shelters.reduce((acc, s) => acc + s.bedsOpen, 0);
  const totalBedsCap = shelters.reduce((acc, s) => acc + s.bedsTotal, 0);
  const totalBlankets = shelters.reduce((acc, s) => acc + s.blanketsOpen, 0);
  const availablePct = totalBedsCap ? Math.round((totalOpenBeds / totalBedsCap) * 100) : 0;
  const nearFullCount = shelters.filter(
    (s) => s.bedsTotal > 0 && s.bedsOpen / s.bedsTotal <= 0.25
  ).length;
  const clinicsCount = shelters.filter((s) => s.type === "CLINIC" || s.hasMedicalAid).length;

  const zoneNameMap = useMemo(
    () => new Map(zones.map((z) => [z.zoneId, z.name])),
    [zones]
  );

  const visibleShelters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...shelters]
      .filter((s) => {
        if (filter === "NEAR_FULL") {
          return s.bedsTotal > 0 && s.bedsOpen / s.bedsTotal <= 0.25;
        }
        if (filter !== "ALL" && s.type !== filter) return false;
        if (!q) return true;
        const zName = (zoneNameMap.get(s.zoneId) ?? "").toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.address.toLowerCase().includes(q) ||
          s.managedByOrg.toLowerCase().includes(q) ||
          zName.includes(q)
        );
      })
      .sort((a, b) => a.bedsOpen / Math.max(1, a.bedsTotal) - b.bedsOpen / Math.max(1, b.bedsTotal));
  }, [shelters, filter, query, zoneNameMap]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020815]/80 p-5 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        style={{
          background:
            "radial-gradient(circle at 12% 10%, rgba(16, 185, 129, 0.14), transparent 42%), radial-gradient(circle at 88% 8%, rgba(56, 189, 248, 0.12), transparent 44%), rgba(6, 17, 36, 0.88)",
          boxShadow: "0 28px 80px rgba(0, 0, 0, 0.65)",
        }}
        className="flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-[26px] p-6 backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-4 pb-4">
          <div>
            <p className="text-[11px] font-light tracking-wide text-emerald-300/80 uppercase">
              Resource Readiness Grid
            </p>
            <h3 className="mt-0.5 text-xl font-light tracking-tight text-white">
              Night Shelters, Relief Tents & 24×7 Clinics
            </h3>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-1.5">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by camp, org, or ward..."
                className="w-48 bg-transparent text-xs font-light text-white placeholder:text-white/40 outline-none"
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-white/[0.08] px-4 py-1.5 text-xs font-normal text-white/85 transition hover:bg-white/15"
            >
              Close
            </button>
          </div>
        </div>

        {/* Top 4 Frosted KPI Telemetry Blocks */}
        <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="fp-subcard rounded-2xl p-3.5">
            <p className="text-[11px] font-light text-white/55">Available Beds</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-light text-white">{totalOpenBeds}</span>
              <span className="text-xs font-light text-emerald-300">{availablePct}% free</span>
            </div>
          </div>
          <div className="fp-subcard rounded-2xl p-3.5">
            <p className="text-[11px] font-light text-white/55">Thermal Blankets</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-light text-white">{totalBlankets.toLocaleString()}</span>
              <span className="text-xs font-light text-amber-200/80">stocked</span>
            </div>
          </div>
          <div className="fp-subcard rounded-2xl p-3.5">
            <p className="text-[11px] font-light text-white/55">Near-Full Watch</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-light text-white">{nearFullCount}</span>
              <span className="text-xs font-light text-red-300">≤25% beds left</span>
            </div>
          </div>
          <div className="fp-subcard rounded-2xl p-3.5">
            <p className="text-[11px] font-light text-white/55">Medical Aid Ready</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-light text-white">{clinicsCount}</span>
              <span className="text-xs font-light text-sky-200/80">24×7 hubs</span>
            </div>
          </div>
        </div>

        {/* Category Filter Bar */}
        <div className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "ALL", label: `All (${shelters.length})` },
                { id: "SHELTER", label: "Night Shelters" },
                { id: "RELIEF_CAMP", label: "Relief Tents" },
                { id: "CLINIC", label: "24×7 Clinics" },
                { id: "NEAR_FULL", label: `Near-Full (${nearFullCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3.5 py-1 text-xs font-normal transition ${
                  filter === tab.id
                    ? "bg-white/15 text-white"
                    : "bg-white/[0.04] text-white/60 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-light text-white/45">
            Click any facility card to focus on map
          </span>
        </div>

        {/* 2-Column Semantic Gradient Card Grid */}
        <div className="fp-scroll min-h-0 flex-1 overflow-y-auto pr-1">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visibleShelters.map((s) => {
              const freeRatio = s.bedsTotal ? s.bedsOpen / s.bedsTotal : 0;
              const isClinic = s.type === "CLINIC";
              const isTent = s.type === "RELIEF_CAMP";
              const barColor =
                freeRatio <= 0.15
                  ? "#ff3b30"
                  : freeRatio <= 0.4
                    ? "#ffcc00"
                    : "#34c759";
              const cardBg = isClinic
                ? "linear-gradient(135deg, rgba(226, 232, 240, 0.12), rgba(15, 28, 48, 0.65))"
                : isTent
                  ? "linear-gradient(135deg, rgba(180, 115, 20, 0.22), rgba(14, 24, 42, 0.68))"
                  : "linear-gradient(135deg, rgba(6, 78, 59, 0.28), rgba(10, 22, 40, 0.68))";
              const iconHtml = isClinic
                ? lowPolyClinicSvg(true)
                : isTent
                  ? lowPolyUnhousedSvg(true)
                  : lowPolyShelterSvg(true);

              return (
                <button
                  key={s.shelterId}
                  type="button"
                  style={{ background: cardBg }}
                  onClick={() => onLocateShelter(s)}
                  className="group flex flex-col justify-between rounded-2xl p-4 text-left transition hover:brightness-110"
                >
                  <div className="flex w-full items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]"
                        dangerouslySetInnerHTML={{ __html: iconHtml }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10.5px] font-normal text-white/60">
                            {HUMAN_TYPE_LABEL[s.type]} · {s.managedByOrg}
                          </span>
                          {s.hasMedicalAid && (
                            <span className="rounded-full bg-red-500/20 px-1.5 py-0.5 text-[9.5px] text-red-200">
                              Medical Aid
                            </span>
                          )}
                        </div>
                        <h4 className="mt-0.5 truncate text-sm font-medium text-white group-hover:text-sky-100">
                          {s.name}
                        </h4>
                        <p className="truncate text-[11px] font-light text-white/50">
                          {zoneNameMap.get(s.zoneId) ?? s.address}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 text-xs text-white/45 transition group-hover:text-white">
                      ↗
                    </span>
                  </div>

                  {/* Visual Bed Capacity & Blanket Metrics */}
                  <div className="mt-3.5 w-full">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-light text-white/70">
                        <strong className="font-medium text-white">{s.bedsOpen}</strong> / {s.bedsTotal} beds open
                      </span>
                      <span className="font-light text-amber-200/80">
                        {s.blanketsOpen} blankets
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        style={{
                          width: `${Math.max(6, Math.round(freeRatio * 100))}%`,
                          backgroundColor: barColor,
                        }}
                        className="h-full rounded-full transition-all duration-500"
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
