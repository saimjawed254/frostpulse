"use client";

import { ScrollEntryStatement, type EntryBeat } from "./ScrollEntryStatement";

const ENTRY_BEATS: [EntryBeat, EntryBeat, EntryBeat] = [
  {
    id: "shield",
    triggerText: "proactive cold-snap shield",
    description:
      "Samples micro-zones every 15 minutes for sudden ΔT ≥ 10°C drops and triggers spoken senior check-ins with family fallback.",
  },
  {
    id: "rescue",
    triggerText: "unified peer rescue",
    description:
      "One network replaces siloed apps: pressing SOS dials neighbors within 500m via spoken brief before expanding to 2 km.",
  },
  {
    id: "subsidiarity",
    triggerText: "strict subsidiarity",
    description:
      "Camp Desks confirm bed handoffs, Ward Coordinators route local vans, and City HQ handles cross-ward backup only.",
  },
];

export function HomeThreeLoopsSection() {
  return (
    <section id="three-loops" className="relative bg-[#030812] text-white">
      <ScrollEntryStatement label="02 · Unified Protection Architecture" beats={ENTRY_BEATS} theme="dark" />
    </section>
  );
}
