"use client";

import { CarFront, CircleParking, LifeBuoy, Settings2, Ticket } from "lucide-react";

export type ToolSheet = "parking" | "traffic" | "rescue" | "ticket" | "settings";

const ITEMS: { id: ToolSheet; label: string; Icon: typeof Ticket; tint: string }[] = [
  { id: "parking", label: "Parkování", Icon: CircleParking, tint: "text-bus" },
  { id: "traffic", label: "Doprava", Icon: CarFront, tint: "text-orange-500" },
  { id: "rescue", label: "WC & pítka", Icon: LifeBuoy, tint: "text-trolley" },
  { id: "ticket", label: "Jízdenka", Icon: Ticket, tint: "text-accent" },
  { id: "settings", label: "Nastavení", Icon: Settings2, tint: "text-muted" },
];

/** Plovoucí spodní lišta „Brno do kapsy“. */
export function BottomBar({ onOpen }: { onOpen: (s: ToolSheet) => void }) {
  return (
    <nav className="dock fixed inset-x-0 z-40 mx-auto w-[calc(100%-1.5rem)] max-w-md" aria-label="Brno do kapsy">
      <ul className="grid grid-cols-5 rounded-2xl border border-line/70 bg-card/90 p-1 shadow-dock backdrop-blur-xl">
        {ITEMS.map(({ id, label, Icon, tint }) => (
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
        ))}
      </ul>
    </nav>
  );
}
