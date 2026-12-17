"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/apiClient";
import { MOCK_ZONES } from "@/lib/mockData";
import type { HealthCondition, PreferredLang } from "@/types/frostpulse";

const CONDITIONS: { id: HealthCondition; label: string }[] = [
  { id: "HYPERTENSION", label: "Blood Pressure" },
  { id: "HEART_DISEASE", label: "Heart Condition" },
  { id: "ASTHMA_COPD", label: "Asthma / Breathing" },
  { id: "DIABETES", label: "Diabetes" },
  { id: "LIVING_ALONE", label: "Living Alone" },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [lang, setLang] = useState<PreferredLang>("hi");
  const [zoneId, setZoneId] = useState("zone_jahangirpuri");
  const [age, setAge] = useState("68");
  const [conditions, setConditions] = useState<HealthCondition[]>([]);
  const [volunteerMode, setVolunteerMode] = useState(false);

  function toggleCondition(c: HealthCondition) {
    setConditions((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const zone = MOCK_ZONES.find((z) => z.zoneId === zoneId) || MOCK_ZONES[0];
    await api.auth.updateProfile({
      lang,
      zoneId,
      lat: zone.lat,
      lon: zone.lon,
      age: Number(age) || undefined,
      conditions,
      volunteerMode,
      available: volunteerMode,
    });
    router.push("/app");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
      <h1 className="text-2xl font-bold text-white">Quick Safety Setup</h1>
      <p className="mt-1 text-xs text-slate-400">Takes 15 seconds to enable cold-snap check-ins and nearby SOS alerts.</p>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div>
          <label className="text-xs font-semibold text-slate-300">Preferred Language</label>
          <div className="mt-1.5 flex gap-2">
            {(["hi", "en"] as PreferredLang[]).map((l) => (
              <button
                type="button"
                key={l}
                onClick={() => setLang(l)}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold ${
                  lang === l ? "bg-cyan-600 text-white" : "border border-slate-700 text-slate-300"
                }`}
              >
                {l === "hi" ? "हिन्दी (Hindi)" : "English"}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-300">Your Ward / Mohalla</label>
          <select
            value={zoneId}
            onChange={(e) => setZoneId(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          >
            {MOCK_ZONES.map((z) => (
              <option key={z.zoneId} value={z.zoneId}>
                {z.name} ({z.wardCode})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-300">Age (Optional)</label>
          <input
            type="number"
            value={age}
            onChange={(e) => setAge(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-300">Health Conditions (Optional)</label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {CONDITIONS.map((c) => (
              <button
                type="button"
                key={c.id}
                onClick={() => toggleCondition(c.id)}
                className={`rounded-full px-3 py-1 text-xs ${
                  conditions.includes(c.id)
                    ? "bg-amber-600 text-white"
                    : "border border-slate-700 text-slate-300"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
          <span>Also receive nearby Volunteer SOS alerts (2km)</span>
          <input
            type="checkbox"
            checked={volunteerMode}
            onChange={(e) => setVolunteerMode(e.target.checked)}
            className="h-4 w-4"
          />
        </label>

        <button type="submit" className="rounded-xl bg-cyan-600 py-2.5 text-sm font-semibold text-white">
          Continue to FrostPulse
        </button>
      </form>
    </main>
  );
}
