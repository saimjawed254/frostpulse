"use client";

import type { FormEvent } from "react";
import { Camera, Minus, Plus } from "lucide-react";

interface UnhousedReportModalProps {
  open: boolean;
  peopleCount: number;
  setPeopleCount: (n: number) => void;
  needsBlanket: boolean;
  setNeedsBlanket: (v: boolean) => void;
  needsMedical: boolean;
  setNeedsMedical: (v: boolean) => void;
  reportNotes: string;
  setReportNotes: (v: string) => void;
  photoPreview: string | null;
  setPhotoPreview: (v: string | null) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function UnhousedReportModal({
  open,
  peopleCount,
  setPeopleCount,
  needsBlanket,
  setNeedsBlanket,
  needsMedical,
  setNeedsMedical,
  reportNotes,
  setReportNotes,
  photoPreview,
  setPhotoPreview,
  onClose,
  onSubmit,
}: UnhousedReportModalProps) {
  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-50 flex items-end justify-center bg-[#030a17]/60 backdrop-blur-md"
      onClick={onClose}
    >
      <form
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
        className="fp-glass-grad w-full rounded-t-[24px] p-5 text-slate-100"
      >
        <div className="flex items-center justify-between pb-3">
          <div>
            <h2 className="text-[15px] font-light text-white">Report Unhoused Person</h2>
            <p className="text-[11px] font-light text-white/50">
              Pin current coordinates to alert nearest shelter
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/[0.08] px-3 py-1 text-xs text-white/80 hover:bg-white/15"
          >
            Close
          </button>
        </div>

        <div className="mt-2 space-y-3 text-xs">
          <div className="fp-subcard flex items-center justify-between rounded-xl px-3.5 py-2.5">
            <span className="font-light text-white/80">People Count</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPeopleCount(Math.max(1, peopleCount - 1))}
                aria-label="Decrease count"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.07] text-white/80 hover:bg-white/15"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-6 text-center font-mono text-sm text-white">{peopleCount}</span>
              <button
                type="button"
                onClick={() => setPeopleCount(Math.min(20, peopleCount + 1))}
                aria-label="Increase count"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.07] text-white/80 hover:bg-white/15"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setNeedsBlanket(!needsBlanket)}
              className={`min-h-[40px] rounded-xl px-3 py-2 text-xs font-normal transition ${
                needsBlanket
                  ? "bg-amber-400/20 text-amber-100"
                  : "fp-subcard text-white/55 hover:text-white/85"
              }`}
            >
              Needs Blanket
            </button>
            <button
              type="button"
              onClick={() => setNeedsMedical(!needsMedical)}
              className={`min-h-[40px] rounded-xl px-3 py-2 text-xs font-normal transition ${
                needsMedical
                  ? "bg-red-500/25 text-red-100"
                  : "fp-subcard text-white/55 hover:text-white/85"
              }`}
            >
              Needs Medical Aid
            </button>
          </div>

          <textarea
            rows={2}
            placeholder="Landmark or shelter details..."
            value={reportNotes}
            onChange={(e) => setReportNotes(e.target.value)}
            className="fp-subcard w-full rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-white/35 focus:outline-none"
          />

          <label className="fp-subcard flex min-h-[40px] cursor-pointer items-center justify-between rounded-xl px-3.5 py-2 text-xs text-white/75 hover:bg-white/[0.08]">
            <span className="flex items-center gap-2">
              <Camera className="h-3.5 w-3.5 text-white/60" />
              <span>{photoPreview ? "Photo attached" : "Attach optional photo"}</span>
            </span>
            {photoPreview && <span className="text-[11px] text-emerald-300">Ready</span>}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  const reader = new FileReader();
                  reader.onload = () => setPhotoPreview(String(reader.result));
                  reader.readAsDataURL(file);
                }
              }}
            />
          </label>
        </div>

        <button
          type="submit"
          className="mt-4 min-h-[44px] w-full rounded-xl bg-white/[0.14] py-2.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/[0.2]"
        >
          Pin Location & Match Shelter
        </button>
      </form>
    </div>
  );
}
