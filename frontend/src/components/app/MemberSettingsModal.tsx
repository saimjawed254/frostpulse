"use client";

import type { FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import SignOutButton from "@/components/SignOutButton";
import type { HealthCondition, TrustedContact } from "@/types/frostpulse";

const HEALTH_CONDITIONS: { id: HealthCondition; label: string }[] = [
  { id: "HYPERTENSION", label: "Blood Pressure" },
  { id: "HEART_DISEASE", label: "Heart Condition" },
  { id: "ASTHMA_COPD", label: "Asthma / Breathing" },
  { id: "DIABETES", label: "Diabetes" },
  { id: "MOBILITY_IMPAIRED", label: "Mobility Aid" },
  { id: "LIVING_ALONE", label: "Living Alone" },
];

interface MemberSettingsModalProps {
  open: boolean;
  editName: string;
  setEditName: (v: string) => void;
  editAge: string;
  setEditAge: (v: string) => void;
  editPhone: string;
  setEditPhone: (v: string) => void;
  editConditions: HealthCondition[];
  setEditConditions: (fn: (prev: HealthCondition[]) => HealthCondition[]) => void;
  editMedNotes: string;
  setEditMedNotes: (v: string) => void;
  editContacts: TrustedContact[];
  setEditContacts: (fn: (prev: TrustedContact[]) => TrustedContact[]) => void;
  newContactName: string;
  setNewContactName: (v: string) => void;
  newContactRel: string;
  setNewContactRel: (v: string) => void;
  newContactPhone: string;
  setNewContactPhone: (v: string) => void;
  editAlertsOn: boolean;
  setEditAlertsOn: (v: boolean) => void;
  settingsSavedMsg: boolean;
  onAddContact: () => void;
  onClose: () => void;
  onSave: (e: FormEvent) => void;
}

export function MemberSettingsModal({
  open,
  editName,
  setEditName,
  editAge,
  setEditAge,
  editPhone,
  setEditPhone,
  editConditions,
  setEditConditions,
  editMedNotes,
  setEditMedNotes,
  editContacts,
  setEditContacts,
  newContactName,
  setNewContactName,
  newContactRel,
  setNewContactRel,
  newContactPhone,
  setNewContactPhone,
  editAlertsOn,
  setEditAlertsOn,
  settingsSavedMsg,
  onAddContact,
  onClose,
  onSave,
}: MemberSettingsModalProps) {
  if (!open) return null;

  return (
    <div
      className="absolute inset-0 z-50 flex items-end justify-center bg-[#030a17]/60 backdrop-blur-md"
      onClick={onClose}
    >
      <form
        onSubmit={onSave}
        onClick={(e) => e.stopPropagation()}
        className="fp-glass-grad fp-scroll max-h-[88%] w-full overflow-y-auto rounded-t-[24px] p-5 text-xs text-slate-100"
      >
        <div className="flex items-center justify-between pb-3">
          <div>
            <h2 className="text-[15px] font-light text-white">Safety & Medical Profile</h2>
            <p className="text-[11px] font-light text-white/50">
              Shared with nearby responders during active SOS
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

        <div className="mt-2 space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 block">
              <span className="text-[11px] font-light text-white/60">Name</span>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="fp-subcard mt-1 min-h-[38px] w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-light text-white/60">Age</span>
              <input
                type="number"
                value={editAge}
                onChange={(e) => setEditAge(e.target.value)}
                className="fp-subcard mt-1 min-h-[38px] w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-[11px] font-light text-white/60">Mobile Number</span>
            <input
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              placeholder="+91..."
              className="fp-subcard mt-1 min-h-[38px] w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
            />
          </label>

          <div>
            <span className="text-[11px] font-light text-white/60">Conditions</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {HEALTH_CONDITIONS.map((c) => {
                const active = editConditions.includes(c.id);
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() =>
                      setEditConditions((prev) =>
                        prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                      )
                    }
                    className={`rounded-full px-3 py-1 text-[11px] transition ${
                      active
                        ? "bg-white/[0.16] text-white"
                        : "fp-subcard text-white/55 hover:text-white/85"
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="text-[11px] font-light text-white/60">Medical & Access Notes</span>
            <textarea
              rows={2}
              value={editMedNotes}
              onChange={(e) => setEditMedNotes(e.target.value)}
              placeholder="Allergies, medications, pacemaker, spare key..."
              className="fp-subcard mt-1 w-full rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/35 focus:outline-none"
            />
          </label>

          <div className="fp-subcard rounded-xl p-3">
            <div className="mb-2 text-[11px] font-light text-white/65">
              Trusted Contacts ({editContacts.length})
            </div>
            <div className="divide-y divide-white/[0.06]">
              {editContacts.map((tc) => (
                <div key={tc.contactId} className="flex items-center justify-between py-2">
                  <div className="min-w-0 truncate">
                    <span className="text-white">{tc.name}</span>{" "}
                    <span className="text-white/45">({tc.relation})</span> ·{" "}
                    <span className="font-mono text-white/75">{tc.phone}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditContacts((prev) =>
                        prev.filter((x) => x.contactId !== tc.contactId)
                      )
                    }
                    aria-label={`Remove ${tc.name}`}
                    className="ml-2 p-1 text-white/40 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <input
                placeholder="Name"
                value={newContactName}
                onChange={(e) => setNewContactName(e.target.value)}
                className="min-h-[34px] rounded-lg bg-[#040d1d]/60 px-2.5 text-[11px] text-white placeholder:text-white/35 focus:outline-none"
              />
              <input
                placeholder="Relation"
                value={newContactRel}
                onChange={(e) => setNewContactRel(e.target.value)}
                className="min-h-[34px] rounded-lg bg-[#040d1d]/60 px-2.5 text-[11px] text-white placeholder:text-white/35 focus:outline-none"
              />
              <div className="flex gap-1">
                <input
                  placeholder="Phone"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  className="min-h-[34px] w-full rounded-lg bg-[#040d1d]/60 px-2.5 text-[11px] text-white placeholder:text-white/35 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={onAddContact}
                  aria-label="Add trusted contact"
                  className="flex min-h-[34px] w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.14] text-white hover:bg-white/[0.22]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditAlertsOn(!editAlertsOn)}
            className="fp-subcard flex min-h-[42px] w-full items-center justify-between rounded-xl px-3.5 py-2 text-left"
          >
            <span className="text-white/85">Peer Rescue Alerts (500m)</span>
            <span className={`text-[11px] ${editAlertsOn ? "text-emerald-300" : "text-white/45"}`}>
              {editAlertsOn ? "Active" : "Paused"}
            </span>
          </button>
        </div>

        {settingsSavedMsg && (
          <p className="mt-2.5 text-center text-xs text-emerald-300">Saved.</p>
        )}

        <button
          type="submit"
          className="mt-4 min-h-[44px] w-full rounded-xl bg-white/[0.14] py-2.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/[0.2]"
        >
          Save Profile
        </button>

        <div className="mt-3 flex items-center justify-center pt-1">
          <SignOutButton />
        </div>
      </form>
    </div>
  );
}
