"use client";

import { ScrollBackdropStatement, type BackdropBeat } from "./ScrollBackdropStatement";

const BLIND_SPOT_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "plunge",
    term: "sudden evening cold plunges",
    figure: "−11.4°C",
    label: "Thermal Plunge Signature",
    caption: "Sharp 6-hour afternoon-to-night drops constrict blood vessels and trigger stroke & BP spikes.",
  },
  {
    id: "fog",
    term: "dense sub-200m fog pockets",
    figure: "95m VIS",
    label: "Localized Visibility Risk",
    caption: "City airports stay clear while riverbank neighborhoods lock into dense fog that delays ambulances.",
  },
  {
    id: "seniors",
    term: "elderly residents living alone",
    figure: "35 ZONES",
    label: "Proactive Family & Ward Shield",
    caption: "High-risk households and unhoused sleepers get ward-level protection before midnight hits.",
  },
];

export function HomeBlindSpotSection() {
  return (
    <section id="blind-spot" className="relative bg-white">
      <ScrollBackdropStatement sectionLabel="01 · The Forecast Blind Spot" beats={BLIND_SPOT_BEATS} />
    </section>
  );
}
