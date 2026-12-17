"use client";

interface DotMatrixChartProps {
  values: number[]; // e.g. 6h temperature history or severity curve
  maxValue?: number;
  accent?: "gold" | "red";
}

export default function DotMatrixChart({
  values,
  maxValue = 22,
  accent = "gold",
}: DotMatrixChartProps) {
  // Interpolate into 14 crisp columns like the reference telemetry histogram
  const cols = 14;
  const rows = 6;
  const sampled: number[] = [];
  for (let c = 0; c < cols; c++) {
    const idx = (c / (cols - 1)) * Math.max(0, values.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.min(values.length - 1, Math.ceil(idx));
    const t = idx - lo;
    const val = (values[lo] ?? 0) * (1 - t) + (values[hi] ?? 0) * t;
    sampled.push(val);
  }

  return (
    <div className="flex items-end gap-1.5" aria-label="Telemetry dot matrix">
      {sampled.map((v, cIdx) => {
        const filled = Math.max(1, Math.min(rows, Math.round((v / maxValue) * rows)));
        return (
          <div key={cIdx} className="flex flex-col-reverse gap-1">
            {Array.from({ length: rows }).map((_, rIdx) => {
              const active = rIdx < filled;
              const isHot = rIdx >= rows - 2;
              const bg = !active
                ? "bg-stone-800/70"
                : accent === "red" || isHot
                ? "bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.65)]"
                : "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.55)]";
              return <span key={rIdx} className={`h-1.5 w-1.5 rounded-full ${bg}`} />;
            })}
          </div>
        );
      })}
    </div>
  );
}
