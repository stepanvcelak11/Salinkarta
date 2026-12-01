"use client";

import { CircleParking, LifeBuoy, Settings, Ticket } from "lucide-react";

export type ToolSheet = "parking" | "rescue" | "ticket" | "settings";

const ITEMS: { id: ToolSheet; label: string; Icon: typeof Ticket }[] = [
  { id: "parking", label: "Parkování", Icon: CircleParking },
  { id: "rescue", label: "WC & pítka", Icon: LifeBuoy },
  { id: "ticket", label: "Jízdenka", Icon: Ticket },
  { id: "settings", label: "Nastavení", Icon: Settings },
];

/** Spodní akční lišta „Brno do kapsy“. */
export function BottomBar({ onOpen }: { onOpen: (s: ToolSheet) => void }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card/95 backdrop-blur pb-safe" aria-label="Brno do kapsy">
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {ITEMS.map(({ id, label, Icon }) => (
          <li key={id}>
            <button type="button" onClick={() => onOpen(id)} className="flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs font-semibold text-muted active:text-accent">
              <Icon className={`h-6 w-6 ${id === "ticket" ? "text-accent" : ""}`} />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
