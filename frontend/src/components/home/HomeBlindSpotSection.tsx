"use client";

import { ScrollBackdropStatement, type BackdropBeat } from "./ScrollBackdropStatement";

const BLIND_SPOT_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "plunge",
    term: "sudden evening cold plunges",
    figure: "−11.4°C",
    label: "6-Hour Plunge Signature",
    caption: "Evening temperatures drop rapidly after sunset, triggering blood-pressure spikes hours before morning forecasts catch up.",
  },
  {
    id: "fog",
    term: "dense sub-200m fog pockets",
    figure: "95m VIS",
    label: "Fog-Stalled Ambulances",
    caption: "Riverbank and transit wards lock into dense fog that slows emergency vehicles, making nearby foot responders critical.",
  },
  {
    id: "seniors",
    term: "elderly residents living alone",
    figure: "AT RISK",
    label: "Isolated Household Blind Spot",
    caption: "Older adults living alone often miss late-night weather alerts and cannot reach helplines fast during power drops or acute symptoms.",
  },
];

export function HomeBlindSpotSection() {
  return (
    <section id="blind-spot" className="relative bg-white">
      <ScrollBackdropStatement sectionLabel="01 · The Forecast Blind Spot" beats={BLIND_SPOT_BEATS} />
    </section>
  );
}
