"use client";

import type { RideView } from "@/lib/map/liveLayer";

const VIEWS: { v: RideView; label: string; hint: string }[] = [
  { v: "driver", label: "Řidič", hint: "Pohled z místa řidiče" },
  { v: "third", label: "Zvenku", hint: "Pohled zvenku za vozem" },
  { v: "inside", label: "Uvnitř", hint: "Pohled dovnitř mezi cestující" },
];

/** Přepínač pohledu při jízdě s vozem (řidič / zvenku / uvnitř). */
export function RideViewSwitch({
  value,
  onChange,
  onZoom,
  className = "",
}: {
  value: RideView;
  onChange: (v: RideView) => void;
  onZoom?: (d: number) => void;
  className?: string;
}) {
  return (
    <div className={`flex shrink-0 items-center gap-1 ${className}`}>
      <div
        role="radiogroup"
        aria-label="Pohled při jízdě"
        className="flex rounded-full bg-card-2 p-0.5"
      >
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
      {/* zvenku jde pohled přiblížit (jinak také dvěma prsty nebo kolečkem) */}
      {onZoom && value === "third" && (
        <div className="flex rounded-full bg-card-2 p-0.5">
          <button
            type="button"
            aria-label="Přiblížit"
            onClick={() => onZoom(1)}
            className="min-h-7 w-7 rounded-full text-sm font-extrabold"
          >
            +
          </button>
          <button
            type="button"
            aria-label="Oddálit"
            onClick={() => onZoom(-1)}
            className="min-h-7 w-7 rounded-full text-sm font-extrabold"
          >
            −
          </button>
        </div>
      )}
    </div>
  );
}
