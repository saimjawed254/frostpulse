"use client";

import { ScrollEntryStatement, type EntryBeat } from "./ScrollEntryStatement";

const ENTRY_BEATS: [EntryBeat, EntryBeat, EntryBeat] = [
  {
    id: "bedrock",
    triggerText: "Bedrock & Polly triage",
    description:
      "Amazon Bedrock scores emergency severity and builds responder checklists, while Polly synthesizes bilingual English and Hindi voice briefs in S3.",
  },
  {
    id: "stepfunctions",
    triggerText: "Step Functions escalation",
    description:
      "Automated state-machine timers alert verified responders within 500 m first, widening to 2 km with SNS and SES alerts if unanswered.",
  },
  {
    id: "authority",
    triggerText: "scoped Cognito authority",
    description:
      "Server-enforced JWT tiers isolate resident apps, shelter bed desks, ward relief dispatch, and city-wide HQ backup.",
  },
];

export function HomeThreeLoopsSection() {
  return (
    <section id="three-loops" className="relative bg-[#030812] text-white">
      <ScrollEntryStatement label="02 · Serverless AWS Core" beats={ENTRY_BEATS} theme="dark" />
    </section>
  );
}
