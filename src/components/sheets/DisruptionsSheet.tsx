"use client";

import { ExternalLink } from "lucide-react";
import type { Disruption, Mode } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { LineBadge } from "../LineBadge";

export function DisruptionsSheet({ open, onClose, items, lineModes }: { open: boolean; onClose: () => void; items: Disruption[]; lineModes: Record<string, Mode> }) {
  return (
    <BottomSheet open={open} onClose={onClose} tall title="Mimořádnosti DPMB" subtitle="Aktuální i plánované na linkách, které používáš">
      <div className="space-y-3">
        {[...items].sort((a, b) => Number(!!a.upcoming) - Number(!!b.upcoming)).map((d) => (
          <article key={d.id} className="card p-4">
            <div className="mb-2 flex flex-wrap items-center gap-1">
              {d.upcoming && <span className="chip mr-1 bg-bus/10 px-2 py-0.5 text-[10px] text-bus">plánováno</span>}
              {d.lines.map((l) => (
                <LineBadge key={l} line={l} mode={lineModes[l] ?? "bus"} night={l.startsWith("N")} size="sm" />
              ))}
            </div>
            <h3 className="font-bold leading-snug">{d.title}</h3>
            {(d.validFrom || d.validTo) && (
              <p className="mt-1 text-xs font-semibold text-muted">
                {d.validFrom ? `od ${d.validFrom}` : ""} {d.validTo ? `do ${d.validTo}` : ""}
              </p>
            )}
            {d.description && <p className="mt-2 whitespace-pre-line text-sm text-muted">{d.description}</p>}
            {d.url && (
              <a href={d.url} target="_blank" rel="noopener noreferrer" className="btn-soft mt-3 min-h-10 text-sm">
                <ExternalLink className="h-4 w-4" /> Detail na dpmb.cz
              </a>
            )}
          </article>
        ))}
      </div>
    </BottomSheet>
  );
}
