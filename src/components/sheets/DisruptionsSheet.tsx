"use client";

import { ExternalLink } from "lucide-react";
import type { Disruption, Mode } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { LineBadge } from "../LineBadge";

export function DisruptionsSheet({ open, onClose, items, lineModes }: { open: boolean; onClose: () => void; items: Disruption[]; lineModes: Record<string, Mode> }) {
  return (
    <BottomSheet open={open} onClose={onClose} tall title="Mimořádnosti DPMB" subtitle="Na linkách, které používáš">
      <div className="space-y-3">
        {items.map((d) => (
          <article key={d.id} className="card p-4">
            <div className="mb-2 flex flex-wrap gap-1">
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
