"use client";

import { useMapPrefs } from "./MapPrefs";
import { useEffect } from "react";
import { observeLeg } from "@/lib/delays";
import { ChevronRight, Footprints, Pencil, Sparkles } from "lucide-react";
import { useApi } from "@/hooks/useApi";
import { catchable, catchVerdict, leaveDelay, legDelay } from "@/lib/catch";
import type { Destination, DestinationIcon as IconName } from "@/lib/settings";
import { formatIn } from "@/lib/time";
import type { TravelStyle } from "@/lib/travelStyle";
import type { ConnectionsResponse, LatLon, Stop } from "@/lib/types";
import { DestinationIcon } from "./DestinationIcon";
import { LineBadge } from "./LineBadge";

const TINT: Record<IconName, string> = {
  home: "bg-rose-500/15 text-rose-500",
  work: "bg-sky-500/15 text-sky-500",
  school: "bg-violet-500/15 text-violet-500",
  station: "bg-indigo-500/15 text-indigo-500",
  shop: "bg-amber-500/15 text-amber-500",
  heart: "bg-pink-500/15 text-pink-500",
  star: "bg-emerald-500/15 text-emerald-500",
  sport: "bg-lime-500/15 text-lime-600",
};

interface TileProps {
  d: Destination;
  stop: Stop | null;
  promoted: boolean;
  now: number;
  walkMin: number;
  walkSpeedKmh: number;
  detour: number;
  style: TravelStyle;
  /** poloha – spoje se hledají i z okolních zastávek (stejně jako v detailu cíle) */
  user?: LatLon | null;
  originStops?: string[];
  exitBufferMin?: number;
  onPick: (d: Destination) => void;
}

/** Náhled nejbližšího spoje přímo na dlaždici. */
function NextPreview({ d, stop, now, walkMin, walkSpeedKmh, detour, style, user, originStops = [], exitBufferMin = 0 }: Omit<TileProps, "promoted" | "onPick">) {
  const { accessible, learnDelays } = useMapPrefs();
  const url = stop
    ? `/api/connections?${new URLSearchParams({ from: stop.id, toLat: String(d.lat), toLon: String(d.lon), limit: "4", speed: String(walkSpeedKmh), detour: String(detour), style, ...(accessible ? { acc: "1" } : {}), ...(d.stops?.length ? { toStops: d.stops.map((s) => s.id).join(",") } : {}), ...(user ? { fromLat: user.lat.toFixed(4), fromLon: user.lon.toFixed(4) } : {}), ...(user && originStops.length ? { fromStops: originStops.join(",") } : {}) })}`
    : null;
  const { data, loading } = useApi<ConnectionsResponse>(url, 60_000);
  // spoje na úvodní obrazovce se obnovují každou minutu – ideální vzorek pro učení zpoždění
  useEffect(() => {
    if (learnDelays && data) data.connections.forEach((c) => c.legs.forEach((l) => observeLeg(l, Date.now())));
  }, [learnDelays, data]);
  if (!stop) return <span className="text-xs text-muted">—</span>;
  if (!data) return <span className={`block h-5 w-24 rounded-md bg-card-2 ${loading ? "animate-pulse" : ""}`} />;
  if (data.walkOnlyMin !== null && data.connections.length === 0) {
    return (
      <span className="flex items-center gap-1 text-xs font-semibold text-ok">
        <Footprints className="h-3.5 w-3.5" /> pěšky {data.walkOnlyMin} min
      </span>
    );
  }
  // první spoj, který se ještě dá stihnout
  const walkFor = (c: ConnectionsResponse["connections"][number]) => (c.originWalkMin !== undefined ? c.originWalkMin + exitBufferMin : walkMin);
  const next = data.connections.find((c) => catchable(catchVerdict(c.legs[0].departure, leaveDelay(c.legs[0]), walkFor(c), now))) ?? null;
  if (!next) return <span className="text-xs text-muted">{data.connections.length ? "nejbližší spoje nestihneš" : "teď nic nejede"}</span>;
  const leg = next.legs[0];
  const v = catchVerdict(leg.departure, leaveDelay(leg), walkFor(next), now);
  // stejně jako v kartě spoje: odjezd včetně zpoždění
  const minutes = (leg.departure + Math.max(0, legDelay(leg) ?? 0) * 60_000 - now) / 60_000;
  return (
    <span className="flex items-center gap-1.5 text-xs font-semibold">
      <LineBadge line={leg.line} mode={leg.mode} night={leg.night} size="xs" />
      {next.transfers > 0 && <span className="text-muted">+{next.transfers}</span>}
      <span className={v.status === "hurry" ? "text-warn" : v.status === "run" ? "text-accent" : "text-ink"}>{minutes < 0.5 ? "teď" : `za ${formatIn(minutes)}`}</span>
    </span>
  );
}

function Tile(props: TileProps) {
  const { d, stop, promoted, onPick } = props;
  return (
    <button
      type="button"
      disabled={!stop}
      onClick={() => onPick(d)}
      className={`card relative flex flex-col gap-3 p-3.5 text-left transition active:scale-[.97] disabled:opacity-60 ${promoted ? "ring-2 ring-accent/70" : ""}`}
    >
      <div className="flex items-center gap-2.5">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${TINT[d.icon]}`}>
          <DestinationIcon icon={d.icon} className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-bold leading-tight">{d.label}</span>
          <span className="block truncate text-[11px] text-muted">{d.placeName}</span>
        </span>
      </div>
      <NextPreview {...props} />
      {promoted && (
        <span className="absolute right-2 top-2 flex h-5 items-center gap-0.5 rounded-full bg-accent px-1.5 text-[10px] font-bold text-white">
          <Sparkles className="h-3 w-3" /> teď
        </span>
      )}
    </button>
  );
}

/** Kompaktní řádek cíle (víc cílů na obrazovce). */
function Row(props: TileProps) {
  const { d, stop, promoted, onPick } = props;
  return (
    <button type="button" disabled={!stop} onClick={() => onPick(d)} className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-card-2 disabled:opacity-60 ${promoted ? "bg-accent/5" : ""}`}>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TINT[d.icon]}`}>
        <DestinationIcon icon={d.icon} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate text-[15px] font-bold leading-tight">
          {d.label}
          {promoted && (
            <span className="flex h-4 items-center gap-0.5 rounded-full bg-accent px-1.5 text-[9px] font-bold text-white">
              <Sparkles className="h-2.5 w-2.5" /> teď
            </span>
          )}
        </span>
        <span className="block truncate text-[11px] text-muted">{d.placeName}</span>
      </span>
      <NextPreview {...props} />
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </button>
  );
}

/** Cíle s náhledem nejbližšího spoje – dlaždice (2 sloupce) nebo kompaktní seznam. */
export function DestinationGrid(props: { destinations: Destination[]; promotedId: string | null; stop: Stop | null; now: number; walkMin: number; walkSpeedKmh: number; detour: number; style: TravelStyle; user?: LatLon | null; originStops?: string[]; exitBufferMin?: number; onPick: (d: Destination) => void; compact?: boolean; onEdit?: () => void }) {
  const { destinations, promotedId, compact = false, onEdit, ...rest } = props;
  return (
    <section aria-label="Kam jedeš?">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-bold text-muted">Kam to bude?</h2>
        {onEdit && (
          <button type="button" onClick={onEdit} className="flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-muted active:bg-card-2" aria-label="Upravit cíle">
            <Pencil className="h-3 w-3" /> Upravit
          </button>
        )}
      </div>
      {compact ? (
        <div className="card divide-y divide-line/60 overflow-hidden p-0">
          {destinations.map((d, i) => (
            <Row key={d.id} d={d} promoted={d.id === promotedId && i === 0} {...rest} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {destinations.map((d, i) => (
            <Tile key={d.id} d={d} promoted={d.id === promotedId && i === 0} {...rest} />
          ))}
        </div>
      )}
    </section>
  );
}
