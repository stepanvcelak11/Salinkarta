"use client";

import { Crosshair, MapPin, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { SIMULATED_PLACES } from "@/lib/places";
import type { Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { ModeIcons } from "../ModeIcon";

interface Props {
  open: boolean;
  onClose: () => void;
  stops: Stop[];
  gpsDenied: boolean;
  onUseGps: () => void;
  onSimulate: (placeId: string) => void;
  onPickStop: (stopId: string) => void;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Výběr polohy: GPS, simulovaná brněnská poloha nebo ruční výběr zastávky ze seznamu. */
export function LocationSheet({ open, onClose, stops, gpsDenied, onUseGps, onSimulate, onPickStop }: Props) {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const n = norm(q.trim());
    const list = n ? stops.filter((s) => norm(s.name).includes(n)) : stops;
    return [...list].sort((a, b) => a.name.localeCompare(b.name, "cs")).slice(0, 60);
  }, [q, stops]);

  return (
    <BottomSheet open={open} onClose={onClose} tall title="Odkud jedeš?" subtitle={gpsDenied ? "Poloha je zamítnutá – vyber zastávku nebo simulovanou polohu." : undefined}>
      <div className="space-y-4">
        <button type="button" className="btn-primary w-full" onClick={onUseGps}>
          <Crosshair className="h-5 w-5" /> Použít GPS
        </button>
        {gpsDenied && <p className="text-xs text-muted">Pokud jsi polohu zamítl(a), povol ji v nastavení prohlížeče pro tento web.</p>}

        <section>
          <h3 className="label">Simulovaná poloha (testování)</h3>
          <div className="grid grid-cols-2 gap-2">
            {SIMULATED_PLACES.map((p) => (
              <button key={p.id} type="button" className="btn-soft min-h-12 justify-start text-left text-sm" onClick={() => onSimulate(p.id)}>
                <MapPin className="h-4 w-4 shrink-0 text-accent" /> <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="label">Zastávka ze seznamu</h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input className="input pl-9" placeholder="Hledat zastávku…" value={q} onChange={(e) => setQ(e.target.value)} type="search" enterKeyHint="search" />
          </div>
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
            {filtered.map((s) => (
              <li key={s.id}>
                <button type="button" className="flex min-h-12 w-full items-center gap-3 px-3 text-left active:bg-card-2" onClick={() => onPickStop(s.id)}>
                  <ModeIcons modes={s.modes} className="h-5 w-5" />
                  <span className="flex-1 truncate font-medium">{s.name}</span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && <li className="p-3 text-sm text-muted">Žádná zastávka neodpovídá.</li>}
          </ul>
        </section>
      </div>
    </BottomSheet>
  );
}
