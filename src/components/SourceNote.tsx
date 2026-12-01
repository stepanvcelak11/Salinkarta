import { Info } from "lucide-react";
import type { DataSource } from "@/lib/types";

/** Poznámka o původu dat jízdního řádu (GTFS IDS JMK vs. záložní model). */
export function SourceNote({ source }: { source: DataSource }) {
  return (
    <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {source === "gtfs"
        ? "Jízdní řády: GTFS IDS JMK (Kordis). Zpoždění: odhad z poloh vozů DPMB."
        : "Jízdní řády: záložní orientační model sítě (GTFS IDS JMK teď není k dispozici). Časy ověř na zastávce."}
    </p>
  );
}
