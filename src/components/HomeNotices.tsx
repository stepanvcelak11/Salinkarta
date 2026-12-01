"use client";

import { CalendarClock, ChevronRight, CreditCard } from "lucide-react";
import { daysLeft } from "@/lib/links";
import type { SalinkartaPass } from "@/lib/settings";
import type { Disruption } from "@/lib/types";

const DAY = new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", weekday: "short", day: "numeric", month: "numeric" });

/** Upozornění do budoucna na úvodní obrazovce: plánované výluky a konec Šalinkarty. */
export function HomeNotices({ upcoming, pass, now, onDisruptions, onPass }: { upcoming: Disruption[]; pass: SalinkartaPass; now: number; onDisruptions: () => void; onPass: () => void }) {
  const left = pass.validTo ? daysLeft(pass.validTo, now) : null;
  const passSoon = left !== null && left <= 7;
  if (upcoming.length === 0 && !passSoon) return null;
  return (
    <div className="space-y-2">
      {passSoon && (
        <button type="button" onClick={onPass} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ring-1 transition active:scale-[.99] ${left! < 0 ? "bg-accent/10 ring-accent/30" : "bg-amber-500/10 ring-amber-500/30"}`}>
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${left! < 0 ? "bg-accent" : "bg-amber-500"}`}>
            <CreditCard className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">{left! < 0 ? "Šalinkarta ti propadla" : left === 0 ? "Šalinkarta dnes končí" : `Šalinkarta končí za ${left} ${left === 1 ? "den" : left! < 5 ? "dny" : "dní"}`}</span>
            <span className="block text-xs text-muted">Prodluž si ji v Brno iD</span>
          </span>
          <ChevronRight className="h-4 w-4 text-muted" />
        </button>
      )}
      {upcoming.slice(0, 2).map((d) => (
        <button key={d.id} type="button" onClick={onDisruptions} className="flex w-full items-center gap-3 rounded-2xl bg-card px-3 py-2.5 text-left ring-1 ring-line/70 transition active:scale-[.99]">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bus/15 text-bus">
            <CalendarClock className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold">{d.title}</span>
            <span className="block truncate text-xs text-muted">
              od {d.startsAt ? DAY.format(new Date(d.startsAt)) : d.validFrom}
              {d.lines.length ? ` · linky ${d.lines.slice(0, 5).join(", ")}` : ""}
            </span>
          </span>
          <span className="chip shrink-0 bg-bus/10 px-2 py-0.5 text-[10px] text-bus">brzy</span>
        </button>
      ))}
    </div>
  );
}
