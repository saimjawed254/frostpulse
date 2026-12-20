"use client";

import { ScrollBackdropStatement, type BackdropBeat } from "./ScrollBackdropStatement";

const BLIND_SPOT_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "plunge",
    term: "sudden evening cold plunges",
    figure: "−11.4°C",
    label: "Example six-hour temperature drop",
    caption: "Weather Shield compares neighborhood temperatures over six hours to flag sharp drops.",
  },
  {
    id: "fog",
    term: "dense sub-200m fog pockets",
    figure: "95m VIS",
    label: "Example low-visibility reading",
    caption: "FrostPulse shows local fog and visibility beside the temperature trend.",
  },
  {
    id: "seniors",
    term: "elderly residents living alone",
    figure: "35 POINTS",
    label: "Patna weather grid",
    caption: "Ward coordinators can use local conditions to prioritize senior check-ins and outreach.",
  },
];

export function HomeBlindSpotSection() {
  return (
    <section id="blind-spot" className="relative bg-white">
      <ScrollBackdropStatement sectionLabel="01 · The Forecast Blind Spot" beats={BLIND_SPOT_BEATS} />
    </section>
  );
}
