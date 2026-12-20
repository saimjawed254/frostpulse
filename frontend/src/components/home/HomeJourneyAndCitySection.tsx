"use client";

import { ScrollBackdropStatement, type BackdropBeat, type BackdropSentence } from "./ScrollBackdropStatement";
import { ScrollSlowScanStatement } from "./ScrollSlowScanStatement";
import { CurtainFlowList, type CurtainFlowStage } from "./CurtainFlowList";
import { InkSeamBridge } from "./InkSeamBridge";

const JOURNEY_BEATS: [BackdropBeat, BackdropBeat, BackdropBeat] = [
  {
    id: "resident",
    term: "residents and high-risk seniors",
    figure: "/app",
    label: "1-Tap Shield & SOS",
    caption: "Receive 15-minute cold check-ins, slide to send SOS with post-call symptoms, or locate open nearby shelters.",
  },
  {
    id: "responder",
    term: "nearby community responders",
    figure: "0–500M",
    label: "Opt-In Peer Rescue",
    caption: "Toggle Responder Mode in the same app to hear incoming spoken briefs and follow live route lines to emergency callers.",
  },
  {
    id: "ward-camp",
    term: "ward drivers and shelter camps",
    figure: "WARD → CAMP",
    label: "Outreach & Bed Privacy",
    caption: "Bystander unhoused pins route strictly to Ward and Shelter desks—never random peers—to dispatch relief vans and beds.",
  },
];

const JOURNEY_SENTENCE: BackdropSentence = {
  prefix: "One platform connects",
  between01: "with",
  between12: "and dispatches",
  suffix: "alongside live shelter inventory.",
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
          sectionLabel="04 · Live City Command Map"
          imageSrc="/images/hero-isometric-grid.jpg"
          imageAlt="FrostPulse Command Center live Patna thermal map, triage queue, and shelter dispatch views"
          captionTitle="Tactical Command Center · /admin"
          captionText="Organic municipal boundaries, live WebSocket emergency queues, shelter bed/blanket counts, and animated relief van routes."
          ctaHref="/admin"
          ctaLabel="Open Interactive Command Map"
        />
      </section>
    </>
  );
}
