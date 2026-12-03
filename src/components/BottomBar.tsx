"use client";

import { BarChart3, Box, CarFront, CircleParking, LifeBuoy, Map, MoonStar, Settings2, Ticket, TramFront, TriangleAlert } from "lucide-react";
import type { DockItem } from "@/lib/settings";

export type ToolSheet = "parking" | "traffic" | "rescue" | "ticket" | "settings" | "stats";
export type DockTarget = DockItem | "settings";

export const DOCK_META: Record<DockTarget, { label: string; Icon: typeof Ticket; tint: string; hint: string }> = {
  ticket: { label: "Jízdenka", Icon: Ticket, tint: "text-accent", hint: "Šalinkarta a jízdenky" },
  rescue: { label: "WC & pítka", Icon: LifeBuoy, tint: "text-trolley", hint: "Záchody, pítka a moje místa" },
  parking: { label: "Parkování", Icon: CircleParking, tint: "text-bus", hint: "Parkoviště a P+R" },
  traffic: { label: "Doprava", Icon: CarFront, tint: "text-orange-500", hint: "Kolony a uzavírky" },
  night: { label: "Noční", Icon: MoonStar, tint: "text-indigo-500 dark:text-indigo-300", hint: "Poslední rozjezd domů" },
  disruptions: { label: "Výluky", Icon: TriangleAlert, tint: "text-amber-500", hint: "Omezení provozu MHD" },
  map: { label: "Mapa", Icon: Map, tint: "text-tram", hint: "Spojení výběrem v mapě" },
  brno3d: { label: "3D Brno", Icon: Box, tint: "text-sky-500", hint: "Zastávky a živé vozy ve 3D" },
  sim: { label: "Autoškola", Icon: TramFront, tint: "text-tram", hint: "Řiď šalinu, autobus nebo trolejbus (simulátor)" },
  stats: { label: "Moje MHD", Icon: BarChart3, tint: "text-violet-500", hint: "Statistiky mých cest" },
  settings: { label: "Nastavení", Icon: Settings2, tint: "text-muted", hint: "" },
};

/** Plovoucí spodní lišta – obsah si uživatel volí v Nastavení. */
export function BottomBar({ items, onOpen, side = false, compact = false, hidden = false }: { items: DockItem[]; onOpen: (s: DockTarget) => void; side?: boolean; compact?: boolean; hidden?: boolean }) {
  if (hidden) return null;
  const all: DockTarget[] = [...items, "settings"];
  return (
    <nav
      className={`dock fixed z-40 ${side ? "left-[calc(env(safe-area-inset-left)+0.75rem)] w-[calc(min(36rem,46vw)-1.5rem-env(safe-area-inset-left))]" : "inset-x-0 mx-auto w-[calc(100%-1.5rem)] max-w-md"}`}
      aria-label="Rychlé nástroje"
    >
      <ul className="grid rounded-2xl border border-line/70 bg-card/90 p-1 shadow-dock backdrop-blur-xl" style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }}>
        {all.map((id) => {
          const { label, Icon, tint } = DOCK_META[id];
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpen(id)}
                className={`flex w-full flex-col items-center justify-center gap-0.5 rounded-xl font-semibold text-muted transition active:scale-95 active:bg-card-2 ${compact ? "h-11 text-[9px]" : "h-14 text-[10px]"}`}
                aria-label={label}
              >
                <Icon className={`${compact ? "h-[18px] w-[18px]" : "h-[22px] w-[22px]"} ${tint}`} strokeWidth={2} />
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
