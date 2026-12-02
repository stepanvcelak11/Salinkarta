"use client";

import { BarChart3, Box, CarFront, CircleParking, LifeBuoy, Map, MoonStar, Settings2, Ticket, TriangleAlert } from "lucide-react";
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
  stats: { label: "Moje MHD", Icon: BarChart3, tint: "text-violet-500", hint: "Statistiky mých cest" },
  settings: { label: "Nastavení", Icon: Settings2, tint: "text-muted", hint: "" },
};

/** Plovoucí spodní lišta – obsah si uživatel volí v Nastavení. */
export function BottomBar({ items, onOpen }: { items: DockItem[]; onOpen: (s: DockTarget) => void }) {
  const all: DockTarget[] = [...items, "settings"];
  return (
    <nav className="dock fixed inset-x-0 z-40 mx-auto w-[calc(100%-1.5rem)] max-w-md lg:left-3 lg:right-auto lg:mx-0 lg:w-[calc(min(36rem,46vw)-1.5rem)] lg:max-w-none" aria-label="Rychlé nástroje">
      <ul className="grid rounded-2xl border border-line/70 bg-card/90 p-1 shadow-dock backdrop-blur-xl" style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }}>
        {all.map((id) => {
          const { label, Icon, tint } = DOCK_META[id];
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpen(id)}
                className="flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold text-muted transition active:scale-95 active:bg-card-2"
              >
                <Icon className={`h-[22px] w-[22px] ${tint}`} strokeWidth={2} />
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
