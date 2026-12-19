"use client";

import { ScrollBackdropStatement, type BackdropBeat } from "./ScrollBackdropStatement";

const BLIND_SPOT_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "plunge",
    term: "sudden evening cold plunges",
    figure: "−11.4°C",
    label: "Thermal Plunge Signature",
    caption: "Weather Shield tracks how quickly temperatures fall over six hours.",
  },
  {
    id: "fog",
    term: "dense sub-200m fog pockets",
    figure: "95m VIS",
    label: "Localized Visibility Risk",
    caption: "Street-level fog can reduce visibility even when a citywide forecast looks clear.",
  },
  {
    id: "seniors",
    term: "elderly residents living alone",
    figure: "35 SAMPLES",
    label: "Proactive Family & Ward Shield",
    caption: "Ward coordinators can check on seniors and prioritize outreach for people sleeping outside.",
  },
];

export function HomeBlindSpotSection() {
  return (
    <section id="blind-spot" className="relative bg-white">
      <ScrollBackdropStatement sectionLabel="01 · The Forecast Blind Spot" beats={BLIND_SPOT_BEATS} />
    </section>
  );
}
