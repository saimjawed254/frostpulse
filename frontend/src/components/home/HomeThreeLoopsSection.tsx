"use client";

import { ScrollEntryStatement, type EntryBeat } from "./ScrollEntryStatement";

const ENTRY_BEATS: [EntryBeat, EntryBeat, EntryBeat] = [
  {
    id: "shield",
    triggerText: "proactive cold-snap shield",
    description:
      "Weather Shield samples Open-Meteo every 15 minutes to track cold and fog. Opt-in senior check-ins can escalate to a trusted contact.",
  },
  {
    id: "rescue",
    triggerText: "unified peer rescue",
    description:
      "SOS Dispatch alerts nearby volunteers within 500 m, with 2 km escalation. AI Triage & Voice prepares an English or Hindi spoken brief.",
  },
  {
    id: "subsidiarity",
    triggerText: "strict subsidiarity",
    description:
      "The Admin Command Center gives Ward coordinators local dispatch, Camp desks shelter handoffs, and HQ city advisories and cross-ward backup.",
  },
];

export function HomeThreeLoopsSection() {
  return (
    <section id="three-loops" className="relative bg-[#030812] text-white">
      <ScrollEntryStatement label="02 · Unified Protection Architecture" beats={ENTRY_BEATS} theme="dark" />
      <p className="mx-auto max-w-4xl px-6 pb-12 text-sm leading-relaxed text-slate-300">
        The citizen PWA combines Cognito authentication, Open-Meteo weather, Bedrock and Polly voice briefs,
        Step Functions SOS escalation, DynamoDB, and API Gateway WebSocket alerts. The judge demo runs with simulated data and browser voice.
      </p>
    </section>
  );
}
