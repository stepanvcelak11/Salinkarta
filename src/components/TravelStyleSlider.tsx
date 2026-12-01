"use client";

import { Coffee, Scale, Zap } from "lucide-react";
import { TRAVEL_STYLE_PARAMS, TRAVEL_STYLES, type TravelStyle } from "@/lib/travelStyle";

const ICONS = { comfort: Coffee, balanced: Scale, rush: Zap } as const;
const ACTIVE: Record<TravelStyle, string> = {
  comfort: "bg-ok text-white",
  balanced: "bg-bus text-white",
  rush: "bg-accent text-white",
};

/** Posuvník stylu cestování: V pohodě · Vyváženě · Spěchám. */
export function TravelStyleSlider({ value, onChange, compact = false }: { value: TravelStyle; onChange: (s: TravelStyle) => void; compact?: boolean }) {
  const idx = TRAVEL_STYLES.indexOf(value);
  return (
    <div>
      <div className="relative grid grid-cols-3 rounded-2xl bg-card-2 p-1" role="radiogroup" aria-label="Styl cestování">
        <span
          className={`absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-xl shadow-card transition-transform duration-300 ease-out ${ACTIVE[value]}`}
          style={{ transform: `translateX(${idx * 100}%)` }}
          aria-hidden
        />
        {TRAVEL_STYLES.map((s) => {
          const Icon = ICONS[s];
          const active = s === value;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(s)}
              className={`relative z-10 flex h-9 items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold transition-colors ${active ? "text-white" : "text-muted"}`}
            >
              <Icon className="h-4 w-4" /> {TRAVEL_STYLE_PARAMS[s].label}
            </button>
          );
        })}
      </div>
      {!compact && <p className="mt-1.5 px-1 text-xs text-muted">{TRAVEL_STYLE_PARAMS[value].hint}</p>}
    </div>
  );
}
