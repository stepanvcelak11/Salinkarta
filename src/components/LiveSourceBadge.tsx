"use client";

import { CalendarClock } from "lucide-react";
import { useEffect, useState } from "react";
import { subscribeSource, type VehicleSource } from "@/lib/liveStore";

/** Štítek v mapě, když vozy jezdí podle jízdního řádu (bez signálu / výpadek živých poloh). */
export function LiveSourceBadge({ className = "absolute right-2 top-2 z-10" }: { className?: string }) {
  const [src, setSrc] = useState<VehicleSource>("none");
  useEffect(() => subscribeSource(setSrc), []);
  if (src !== "schedule") return null;
  return (
    <span className={`${className} flex items-center gap-1 rounded-full bg-card/95 px-2.5 py-1 text-[11px] font-bold text-warn shadow-card`}>
      <CalendarClock className="h-3.5 w-3.5" /> Vozy podle jízdního řádu
    </span>
  );
}
