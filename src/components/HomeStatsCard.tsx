"use client";

import { BarChart3, ChevronRight, Leaf } from "lucide-react";
import { useEffect, useState } from "react";
import { computeStats, loadLogs, type Stats } from "@/lib/trip";

/** Mini přehled „Moje MHD“ za tento měsíc na úvodní obrazovce. */
export function HomeStatsCard({ onOpen, refreshKey }: { onOpen: () => void; refreshKey?: string | null }) {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    const d = new Date();
    const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    setS(computeStats(loadLogs().filter((l) => l.dep >= from)));
  }, [refreshKey]);
  if (!s) return null;
  const month = new Date().toLocaleDateString("cs-CZ", { month: "long" });
  return (
    <button type="button" onClick={onOpen} className="card flex w-full items-center gap-3 p-3.5 text-left transition active:scale-[.98]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-500">
        <BarChart3 className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{s.trips ? `${month}: ${s.trips} ${s.trips === 1 ? "cesta" : s.trips < 5 ? "cesty" : "cest"} · ${s.km.toLocaleString("cs-CZ")} km` : "Moje MHD"}</span>
        <span className="flex items-center gap-1 truncate text-xs text-muted">
          {s.trips ? (
            <>
              <Leaf className="h-3 w-3 text-ok" /> {s.co2SavedKg.toLocaleString("cs-CZ")} kg CO₂ ušetřeno{s.topLines[0] ? ` · nejčastěji ${s.topLines[0].line}` : ""}
            </>
          ) : (
            "Statistiky začnou s prvním „Jedu tímto“"
          )}
        </span>
      </span>
      <ChevronRight className="h-5 w-5 text-muted" />
    </button>
  );
}
