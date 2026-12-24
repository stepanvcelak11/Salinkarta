"use client";

import { ChevronDown, Clock, Footprints, Map as MapIcon, Navigation2, Repeat, Share2, Users } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { observeLeg, typicalDelay } from "@/lib/delays";
import { CROWD_LABEL, estimateCrowd, type CrowdLevel } from "@/lib/crowd";
import { formatClock, formatIn } from "@/lib/time";
import type { Connection, LatLon, Leg } from "@/lib/types";
import { CatchBadge } from "./CatchBadge";
import { atStopWalk, leaveDelay, legDelay, shownWalkMinutes } from "@/lib/catch";
import { LineBadge } from "./LineBadge";
import { useMapPrefs } from "./MapPrefs";

const RouteMap = dynamic(() => import("./RouteMap").then((m) => m.RouteMap), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse rounded-xl bg-card-2" />,
});

const DAY = new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", weekday: "short", day: "numeric", month: "numeric" });

interface Props {
  connection: Connection;
  walkMin: number;
  now: number;
  user: LatLon | null;
  fastest?: boolean;
  showCatch?: boolean;
  target?: (LatLon & { name: string }) | null;
  /** rezerva na cestu z budovy – připočte se k chůzi na jinou výchozí zastávku */
  exitBufferMin?: number;
  /** „Jedu tímto“ – spustí hlídání cesty */
  onRide?: () => void;
  /** doplňující štítky (počasí, budka…) */
  extra?: ReactNode;
}

const CROWD_TONE: Record<CrowdLevel, string> = { 1: "text-ok", 2: "text-warn", 3: "text-accent" };

/** Obsazenost vozu (odhad, případně z vlastních hlášení). */
export function CrowdChip({ line, mode, at }: { line: string; mode: Leg["mode"]; at: number }) {
  const c = estimateCrowd(line, mode, at);
  return (
    <span className={`chip bg-card-2 px-2 py-0.5 text-[11px] ${CROWD_TONE[c.level]}`} title={c.mine ? "podle tvých hlášení" : "odhad podle denní doby a linky"}>
      <Users className="h-3 w-3" />
      {CROWD_LABEL[c.level]}
      <span className="font-normal text-muted">{c.mine ? "· tvoje hlášení" : "· odhad"}</span>
    </span>
  );
}

/** Textové shrnutí spoje pro sdílení. */
/** „Obvykle +3 min“ – z vlastní historie skutečných zpoždění tohoto spoje. */
export function UsualChip({ leg }: { leg: Leg }) {
  const { learnDelays } = useMapPrefs();
  const t = useMemo(() => (learnDelays ? typicalDelay(leg.line, leg.fromStopId, leg.departure) : null), [learnDelays, leg.line, leg.fromStopId, leg.departure]);
  if (!t) return null;
  const late = t.median >= 1;
  return (
    <span className={`chip ${late ? "bg-warn/10 text-warn" : "bg-ok/10 text-ok"}`} title={`Podle ${t.days} dní, kdy jsem tenhle spoj sledoval`}>
      <Clock className="h-3.5 w-3.5" /> {late ? `obvykle +${t.median} min` : "obvykle včas"}
      <span className="font-normal opacity-75">· {t.days} dní</span>
    </span>
  );
}

export function connectionText(c: Connection, targetName?: string): string {
  const parts = c.legs.map((l, i) => `${i === 0 ? "" : "→ přestup: "}${l.line} v ${formatClock(l.departure)} z ${l.fromStopName}${l.fromPlatform?.code ? ` (nást. ${l.fromPlatform.code})` : ""} do ${l.toStopName}`);
  return `Jedu: ${parts.join(" ")}. ${targetName ? `V cíli (${targetName})` : "V cíli"} asi v ${formatClock(c.arrival)}.`;
}

function TransferGap({ leg, minutes, prevStop }: { leg: Leg; minutes: number; prevStop: string }) {
  const walk = leg.transferWalkMin;
  const otherStop = prevStop !== leg.fromStopName;
  const same = !otherStop && leg.transferDistanceM !== null && leg.transferDistanceM !== undefined && leg.transferDistanceM < 15;
  // přeběhni = méně času než normální docházka; těsný = rezerva pod minutu
  const run = walk !== undefined ? minutes < walk : minutes < 1;
  const tight = !run && walk !== undefined && minutes - walk < 1;
  const walkText =
    walk === undefined
      ? null
      : same
        ? "stejné nástupiště"
        : `${otherStop ? `pěšky na ${leg.fromStopName} · ` : ""}chůze ~${Math.max(1, Math.round(walk))} min${leg.transferDistanceM ? ` · ${leg.transferDistanceM} m` : ""}`;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      <span className={`rounded-md px-1.5 text-[11px] font-bold ${run ? "bg-accent/15 text-accent" : tight ? "bg-warn/20 text-warn" : "bg-card text-ink"}`}>
        {minutes} min na přestup{run ? " · přeběhni!" : tight ? " · těsný" : ""}
      </span>
      {walkText && <span className="text-[11px] text-muted">{walkText}</span>}
    </span>
  );
}

/** Detail: časová osa všech úseků se zastávkami. */
function Timeline({ connection, target }: { connection: Connection; target?: (LatLon & { name: string }) | null }) {
  const [openLeg, setOpenLeg] = useState<number | null>(null);
  return (
    <ol className="relative mt-3 space-y-0 text-sm">
      {connection.legs.map((leg, i) => {
        const path = leg.path ?? [];
        const inner = path.slice(1, -1);
        const prev = connection.legs[i - 1];
        return (
          <li key={i}>
            {prev && (
              <div className="flex items-center gap-2 py-1.5 pl-[7px] text-xs text-muted">
                <span className="h-6 border-l-2 border-dotted border-muted/60" aria-hidden />
                <Footprints className="h-3.5 w-3.5" />
                {prev.toStopName !== leg.fromStopName ? `pěšky na ${leg.fromStopName}` : prev.line === leg.line ? `vystup a počkej na další ${leg.line} směr ${leg.headsign}` : "přestup"} · {Math.round((leg.departure - prev.arrival) / 60_000)} min
              </div>
            )}
            <div className="flex gap-3">
              <div className="flex flex-col items-center pt-1">
                <span className={`h-4 w-4 shrink-0 rounded-full border-[3px] ${leg.night ? "border-night" : leg.mode === "tram" ? "border-tram" : leg.mode === "trolleybus" ? "border-trolley" : "border-bus"} bg-card`} />
                <span className={`w-1 flex-1 rounded-full ${leg.night ? "bg-night" : leg.mode === "tram" ? "bg-tram" : leg.mode === "trolleybus" ? "bg-trolley" : "bg-bus"}`} />
                <span className={`h-4 w-4 shrink-0 rounded-full border-[3px] ${leg.night ? "border-night" : leg.mode === "tram" ? "border-tram" : leg.mode === "trolleybus" ? "border-trolley" : "border-bus"} bg-card`} />
              </div>
              <div className="min-w-0 flex-1 pb-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-bold">{leg.fromStopName}</span>
                  <span className="shrink-0 font-bold tabular-nums">{formatClock(leg.departure)}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                  <LineBadge line={leg.line} mode={leg.mode} night={leg.night} size="xs" />
                  <span className="truncate">směr {leg.headsign}</span>
                  {leg.fromPlatform?.code && <span className="shrink-0">· nást. {leg.fromPlatform.code}</span>}
                </div>
                {inner.length > 0 && (
                  <button type="button" onClick={() => setOpenLeg(openLeg === i ? null : i)} className="my-1.5 flex items-center gap-1 text-xs font-semibold text-muted" aria-expanded={openLeg === i}>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${openLeg === i ? "rotate-180" : ""}`} />
                    {inner.length} {inner.length === 1 ? "zastávka" : inner.length < 5 ? "zastávky" : "zastávek"} · {Math.round((leg.arrival - leg.departure) / 60_000)} min
                  </button>
                )}
                {openLeg === i && (
                  <ul className="mb-1.5 space-y-0.5 text-xs text-muted">
                    {inner.map((p, j) => (
                      <li key={j} className="flex justify-between gap-2">
                        <span className="truncate">{p.name}</span>
                        <span className="tabular-nums">{formatClock(p.time)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-bold">{leg.toStopName}</span>
                  <span className="shrink-0 font-bold tabular-nums">{formatClock(leg.arrival)}</span>
                </div>
              </div>
            </div>
          </li>
        );
      })}
      {connection.walkToTargetMin > 0 && (
        <li className="flex items-center gap-2 pt-1.5 pl-[7px] text-xs text-muted">
          <span className="h-5 border-l-2 border-dotted border-muted/60" aria-hidden />
          <Footprints className="h-3.5 w-3.5" /> pěšky do cíle{target ? ` (${target.name})` : ""} · {connection.walkToTargetMin} min · v cíli {formatClock(connection.arrival)}
        </li>
      )}
    </ol>
  );
}

const VEHICLE_WORD: Record<Leg["mode"], string> = { tram: "Šalina", trolleybus: "Trolejbus", bus: "Autobus" };

/** Živě: kde je teď vůz, kterým pojedeš. */
function LiveLine({ vehicle, mode }: { vehicle: NonNullable<Leg["vehicle"]>; mode: Leg["mode"] }) {
  const { accessible } = useMapPrefs();
  const n = vehicle.stopsAway;
  const where =
    n === 0 ? "už je na zastávce" : `je u zastávky ${vehicle.lastStopName} · ${n} ${n === 1 ? "zastávka" : n < 5 ? "zastávky" : "zastávek"} před tebou`;
  return (
    <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-ok/10 px-2 py-1.5 text-[12px] leading-snug">
      <span className="relative mt-1 flex h-2 w-2 shrink-0" aria-hidden>
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-ok" />
      </span>
      <span className="min-w-0">
        <b>Živě:</b> {VEHICLE_WORD[mode]} č. {vehicle.id} {where}
        {vehicle.lowFloor && <span className="text-muted"> · nízkopodlažní</span>}
        {!vehicle.lowFloor && (
          <b className={accessible ? "mt-1 block rounded-md bg-tram/15 px-1.5 py-0.5 text-tram" : "text-warn"}>
            {accessible ? " ♿ Vysoká podlaha – se schody. Zvaž další spoj." : " · vysoká podlaha"}
          </b>
        )}
      </span>
    </p>
  );
}

/** Jeden spoj: linka, směr, odjezd, přestupy, „Stíhám to?“ a rozbalitelný detail s mapou a sdílením. */
export function ConnectionCard({ connection, walkMin, now, user, fastest = false, showCatch = true, target = null, exitBufferMin = 0, onRide, extra }: Props) {
  const [open, setOpen] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [shared, setShared] = useState(false);
  const first = connection.legs[0];
  const delay = first.delayMin;
  const vehicle = first.vehicle ?? null;
  // odhad podle skutečné polohy vozu: když je vůz dál, než by měl být, přijede později
  const liveLate = legDelay(first);
  const realDeparture = first.departure + Math.max(0, liveLate ?? 0) * 60_000;
  const minutesTo = (realDeparture - now) / 60_000;
  const altOrigin = connection.originWalkMin !== undefined;
  const effectiveWalk = altOrigin ? connection.originWalkMin! + exitBufferMin : walkMin;
  const { learnDelays } = useMapPrefs();
  // učení zpoždění: živý vůz těsně před odjezdem = skutečné zpoždění spoje
  useEffect(() => {
    if (learnDelays) connection.legs.forEach((l) => observeLeg(l, now));
  }, [learnDelays, connection, now]);

  const share = async () => {
    const text = connectionText(connection, target?.name);
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setShared(true);
        window.setTimeout(() => setShared(false), 2000);
      }
    } catch {
      /* zrušeno */
    }
  };

  return (
    <article className={`card p-3.5 ${altOrigin ? "ring-1 ring-bus/40" : ""}`}>
      {altOrigin && (
        <p className="mb-2 flex items-center gap-1.5 rounded-lg bg-bus/10 px-2 py-1 text-[11px] font-bold text-bus">
          <Footprints className="h-3.5 w-3.5" /> Z vedlejší zastávky {first.fromStopName} · {connection.originWalkMin} min pěšky
        </p>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} className="block w-full text-left" aria-expanded={open}>
        <div className="flex items-start gap-3">
          <LineBadge line={first.line} mode={first.mode} night={first.night} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-sm text-muted">
              <span className="shrink-0">směr</span>
              <span className="truncate font-semibold text-ink">{first.headsign}</span>
              {fastest && <span className="chip ml-auto shrink-0 bg-accent/10 px-2 py-0.5 text-[10px] text-accent">⚡ nejrychlejší</span>}
              {!fastest && connection.transfers === 0 && <span className="chip ml-auto shrink-0 bg-card-2 px-2 py-0.5 text-[10px] text-muted">bez přestupu</span>}
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
              <span className="text-xl font-extrabold tabular-nums">{formatClock(first.departure)}</span>
              {liveLate !== null && liveLate > 0 && <span className="text-sm font-bold text-accent">+{liveLate} min</span>}
              {liveLate === 0 && <span className="text-xs font-semibold text-ok">včas</span>}
              <span className="text-sm text-muted">{minutesTo <= 0.5 ? (minutesTo < -1 ? "" : "odjíždí") : minutesTo > 24 * 60 ? DAY.format(first.departure) : `za ${formatIn(minutesTo)}`}</span>
            </div>
          </div>
        </div>

        {vehicle && <LiveLine vehicle={vehicle} mode={first.mode} />}

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <CrowdChip line={first.line} mode={first.mode} at={first.departure} />
          {liveLate === null && <UsualChip leg={first} />}
          {extra}
        </div>

        {/* kde nastoupit a kde vystoupit – název zastávky, ne jen konečná linky */}
        <div className="mt-2.5 grid grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-0.5 text-[13px]">
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Nástup</span>
          <span className="min-w-0 truncate">
            <b>{first.fromStopName}</b>
            {first.fromPlatform?.code && <span className="text-muted"> · nástupiště {first.fromPlatform.code}</span>}
          </span>
          <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Výstup</span>
          <span className="min-w-0 truncate">
            <b>{connection.legs[connection.legs.length - 1].toStopName}</b>
            <span className="text-muted"> · {formatClock(connection.legs[connection.legs.length - 1].arrival)}</span>
          </span>
        </div>

        {!open && connection.legs.length > 1 && (
          <div className="mt-3 space-y-2 rounded-xl bg-card-2 p-3 text-sm">
            {connection.legs.map((leg, i) => (
              <div key={`${leg.line}-${i}`} className="flex items-start gap-2">
                {i > 0 ? <Repeat className="mt-1 h-4 w-4 shrink-0 text-muted" aria-label="přestup" /> : <span className="w-4 shrink-0" />}
                <LineBadge line={leg.line} mode={leg.mode} night={leg.night} size="sm" />
                <span className={`min-w-0 flex-1 ${i === 0 ? "truncate" : ""}`}>
                  {i === 0 ? (
                    <>
                      do <b>{leg.toStopName}</b> ({formatClock(leg.arrival)})
                    </>
                  ) : (
                    <>
                      {formatClock(leg.departure)}
                      {leg.fromPlatform?.code ? ` (nást. ${leg.fromPlatform.code})` : ""} → <b>{leg.toStopName}</b>
                      <TransferGap leg={leg} prevStop={connection.legs[i - 1].toStopName} minutes={Math.round((leg.departure - connection.legs[i - 1].arrival) / 60_000)} />
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </button>

      {open && <Timeline connection={connection} target={target} />}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {showCatch ? (
          <span className="flex flex-col gap-0.5">
            <CatchBadge departure={first.departure} delayMin={leaveDelay(first)} walkMin={effectiveWalk} now={now} />
            <span className="pl-1 text-[11px] text-muted">{atStopWalk(effectiveWalk) ? "jsi na zastávce" : `odhad ~${shownWalkMinutes(effectiveWalk)} min na zastávku`}</span>
          </span>
        ) : (
          <span className="text-xs font-semibold text-muted">{connection.transfers === 0 ? "bez přestupu" : `${connection.transfers}× přestup`}</span>
        )}
        <span className="flex items-center gap-1 text-sm text-muted">
          <Clock className="h-4 w-4" /> v cíli {formatClock(connection.arrival)}
          {connection.walkToTargetMin > 0 && (
            <span className="ml-1 flex items-center gap-0.5">
              <Footprints className="h-3.5 w-3.5" />
              {connection.walkToTargetMin}′
            </span>
          )}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <button type="button" onClick={() => setOpen((o) => !o)} className="btn-soft min-h-9 px-2 text-[13px]" aria-expanded={open}>
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} /> Detail
        </button>
        <button type="button" onClick={() => setShowMap((v) => !v)} className={`btn min-h-9 px-2 text-[13px] ${showMap ? "bg-ink text-bg" : "bg-card-2 text-ink"}`} aria-expanded={showMap}>
          <MapIcon className="h-4 w-4" /> Mapa
        </button>
        <button type="button" onClick={share} className="btn-soft min-h-9 px-2 text-[13px]">
          <Share2 className="h-4 w-4" /> {shared ? "Zkopírováno" : "Sdílet"}
        </button>
      </div>
      {onRide && (
        <button type="button" onClick={onRide} className="btn-primary mt-2 min-h-10 w-full text-[14px]">
          <Navigation2 className="h-4 w-4" /> Jedu tímto – hlídej mi to
        </button>
      )}
      {showMap && (
        <div className="mt-2 animate-fade-in">
          <RouteMap connection={connection} user={user} target={target} />
        </div>
      )}
    </article>
  );
}

export function ConnectionSkeleton() {
  return (
    <div className="card animate-pulse p-4" aria-hidden>
      <div className="flex gap-3">
        <div className="h-12 w-14 rounded-lg bg-card-2" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-2/3 rounded bg-card-2" />
          <div className="h-6 w-1/3 rounded bg-card-2" />
        </div>
      </div>
      <div className="mt-4 h-6 w-1/2 rounded-full bg-card-2" />
    </div>
  );
}
