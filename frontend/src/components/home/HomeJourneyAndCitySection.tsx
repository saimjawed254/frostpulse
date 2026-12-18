"use client";

import { ScrollBackdropStatement, type BackdropBeat, type BackdropSentence } from "./ScrollBackdropStatement";
import { ScrollSlowScanStatement } from "./ScrollSlowScanStatement";
import { CurtainFlowList, type CurtainFlowStage } from "./CurtainFlowList";
import { InkSeamBridge } from "./InkSeamBridge";

const JOURNEY_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "screening",
    term: "quiet cold-snap screening",
    figure: "T−6 HRS",
    label: "Preventive Trigger",
    caption: "Ward weather checks remind seniors early without battery drain or constant GPS polling.",
  },
  {
    id: "neighbor-calls",
    term: "one-tap neighbor calls",
    figure: "T+0:18",
    label: "Sub-Minute Spoken Brief",
    caption: "Nearby members within 500m receive an answer-and-listen spoken triage brief immediately.",
  },
  {
    id: "shelter-handoffs",
    term: "live shelter handoffs",
    figure: "4 MIN",
    label: "Coordinated Relief",
    caption: "Shelter desks reserve beds & thermal blankets live as vans navigate around dense fog.",
  },
];

const JOURNEY_SENTENCE: BackdropSentence = {
  prefix: "From first detection to warm beds, one alert moves seamlessly from",
  between01: "through",
  between12: "to",
  suffix: "within minutes.",
};

const CURTAIN_STAGES: CurtainFlowStage[] = [
  {
    step: "01",
    time: "T − 6 HRS",
    title: "PREVENTIVE CHECK-IN",
    summary: "Flags sudden ΔT ≥ 10°C cold plunges early and checks in with trusted-contact fallback.",
    actionLabel: "Citizen Shield",
    href: "/app",
  },
  {
    step: "02",
    time: "T + 0:00",
    title: "ONE-TAP SOS & PIN",
    summary: "Triggers General Emergency in 3 seconds or drops an Unhoused Person pin on sight.",
    actionLabel: "Open SOS View",
    href: "/app",
  },
  {
    step: "03",
    time: "T + 0:18",
    title: "SPOKEN 500M CALL",
    summary: "Dispatches an answer-and-listen audio brief to nearby neighbors, expanding to 2 km if missed.",
    actionLabel: "Responder View",
    href: "/app",
  },
  {
    step: "04",
    time: "T + 4:00",
    title: "SHELTER HANDOFF",
    summary: "Routes outreach vans around fog pockets to confirmed open night-shelter beds & blankets.",
    actionLabel: "Command Map",
    href: "/admin",
  },
];

export function HomeJourneyAndCitySection() {
  return (
    <>
      {/* 03 / END-TO-END FLOW: White Ground + Edge-to-Edge Curtain Row Reveal */}
      <section id="journey" className="relative bg-white pb-20 sm:pb-28">
        <ScrollBackdropStatement
          sectionLabel="03 · End-to-End Rescue Flow"
          beats={JOURNEY_BEATS}
          sentence={JOURNEY_SENTENCE}
        />

        <CurtainFlowList stages={CURTAIN_STAGES} backdropSrc="/images/hero-command-dashboard.jpg" />
      </section>

      <InkSeamBridge
        topColor="#ffffff"
        bottomColor="#030812"
        rimColor="#184a88"
        rimStrength={0.62}
        above={54}
        below={92}
        seedOffset={5.1}
      />

      {/* 04 / LIVE OPERATIONS: Obsidian #030812 Ground + Single-Stop Slow Scan Image on Right */}
      <section id="city-sandbox" className="relative bg-[#030812] text-white">
        <ScrollSlowScanStatement
          sectionLabel="04 · Live City Operations Map"
          imageSrc="/images/hero-isometric-grid.jpg"
          imageAlt="FrostPulse Command Center isometric multi-panel triage and thermal drop thread dispatch views"
          captionTitle="Live Command Views (/admin)"
          captionText="290-ward thermal grid, spoken 500m triage guidance, and Camp-to-HQ shelter capacities in real time."
          ctaHref="/admin"
          ctaLabel="Open Interactive Command Map"
        />
      </section>
    </>
  );
}
