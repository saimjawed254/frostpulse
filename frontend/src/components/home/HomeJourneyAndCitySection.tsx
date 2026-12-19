"use client";

import { ScrollBackdropStatement, type BackdropBeat, type BackdropSentence } from "./ScrollBackdropStatement";
import { ScrollSlowScanStatement } from "./ScrollSlowScanStatement";
import { CurtainFlowList, type CurtainFlowStage } from "./CurtainFlowList";
import { InkSeamBridge } from "./InkSeamBridge";

const JOURNEY_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "screening",
    term: "weather alerts and check-ins",
    figure: "MONITOR",
    label: "Preventive Trigger",
    caption: "Ward weather checks remind seniors early without battery drain or constant GPS polling.",
  },
  {
    id: "neighbor-calls",
    term: "local SOS and spoken triage",
    figure: "RESPOND",
    label: "Spoken Triage",
    caption: "Nearby volunteers receive an in-app alert with a spoken response brief.",
  },
  {
    id: "shelter-handoffs",
    term: "ward dispatch and shelter handoffs",
    figure: "HAND OFF",
    label: "Coordinated Relief",
    caption: "Ward teams assign relief vans, and Camp desks confirm bed and blanket handoffs.",
  },
];

const JOURNEY_SENTENCE: BackdropSentence = {
  prefix: "Follow an incident from",
  between01: "through",
  between12: "to",
  suffix: "in the citizen app and Admin Command Center.",
};

const CURTAIN_STAGES: CurtainFlowStage[] = [
  {
    step: "01",
    time: "MONITOR",
    title: "PREVENTIVE CHECK-IN",
    summary: "Flags sudden ΔT ≥ 10°C cold plunges early and checks in with trusted-contact fallback.",
    actionLabel: "Citizen Shield",
    href: "/app",
  },
  {
    step: "02",
    time: "REPORT",
    title: "SOS & OUTREACH PIN",
    summary: "Slide to send an SOS, or pin a location to request outreach for people without shelter.",
    actionLabel: "Open SOS View",
    href: "/app",
  },
  {
    step: "03",
    time: "RESPOND",
    title: "SPOKEN 500M CALL",
    summary: "Dispatches an answer-and-listen audio brief to nearby neighbors, expanding to 2 km if missed.",
    actionLabel: "Responder View",
    href: "/app",
  },
  {
    step: "04",
    time: "HAND OFF",
    title: "SHELTER HANDOFF",
    summary: "Ward teams coordinate relief vans, open beds, and thermal blankets.",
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
          captionText="Citywide micro-zone thermal grid, spoken 500m triage guidance, and live shelter capacities in real time."
          ctaHref="/admin"
          ctaLabel="Open Interactive Command Map"
        />
      </section>
    </>
  );
}
