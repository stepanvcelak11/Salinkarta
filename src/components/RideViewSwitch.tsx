"use client";

import type { RideView } from "@/lib/map/liveLayer";

const VIEWS: { v: RideView; label: string; hint: string }[] = [
  { v: "driver", label: "Řidič", hint: "Pohled z místa řidiče" },
  { v: "third", label: "Zvenku", hint: "Pohled zvenku za vozem" },
  { v: "inside", label: "Uvnitř", hint: "Pohled dovnitř mezi cestující" },
];

/** Přepínač pohledu při jízdě s vozem (řidič / zvenku / uvnitř). */
export function RideViewSwitch({ value, onChange, className = "" }: { value: RideView; onChange: (v: RideView) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label="Pohled při jízdě" className={`flex shrink-0 rounded-full bg-card-2 p-0.5 ${className}`}>
      {VIEWS.map(({ v, label, hint }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          title={hint}
          onClick={() => onChange(v)}
          className={`min-h-7 rounded-full px-2 text-[11px] font-extrabold ${value === v ? "bg-accent text-white shadow-card" : "text-muted"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
