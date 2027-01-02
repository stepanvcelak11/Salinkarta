"use client";

import { AlarmClock, BellRing, Check, ChevronRight, Footprints, Navigation2, OctagonAlert, Share2, Sun, Users, X } from "lucide-react";
import { encodeTrip, shareUrl } from "@/lib/tripShare";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useMapPrefs } from "../MapPrefs";
import type { TripApi } from "@/hooks/useTrip";
import { useApi } from "@/hooks/useApi";
import { CROWD_LABEL, reportCrowd, type CrowdLevel } from "@/lib/crowd";
import { askNotify, notifyPermission, type NotifyPermission } from "@/lib/notify";
import type { Settings } from "@/lib/settings";
import { formatClock, formatIn } from "@/lib/time";
import type { ActiveTrip } from "@/lib/trip";
import type { TripState } from "@/lib/tripLive";
import type { Connection, ConnectionsResponse, LatLon } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { ConnectionCard } from "../ConnectionCard";
import { LineBadge } from "../LineBadge";
import { getHereStop, isMoving } from "@/lib/motion";

const RouteMap = dynamic(() => import("../RouteMap").then((m) => m.RouteMap), { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-xl bg-card-2" /> });

const VEH: Record<string, string> = { tram: "Šalina", trolleybus: "Trolejbus", bus: "Autobus" };
const stopsWord = (n: number) => (n === 1 ? "zastávku" : n >= 2 && n <= 4 ? "zastávky" : "zastávek");
const inMin = (m: number) => (m <= 0.5 ? "teď" : `za ${formatIn(m)}`);

/** Krátké shrnutí, co se teď děje (pro proužek na úvodní obrazovce i detail). */
export function phaseText(trip: ActiveTrip, st: TripState | null): { title: string; sub: string; tone: "ok" | "warn" | "alert" | "info" } {
  const legs = trip.connection.legs;
  if (!st) return { title: `Jedeš ${legs.map((l) => l.line).join(" → ")}`, sub: "Načítám živé polohy…", tone: "info" };
  const ph = st.phase;
  const plat = (i: number) => (legs[i].fromPlatform?.code ? `, nást. ${legs[i].fromPlatform!.code}` : "");
  if (ph.kind === "go") {
    const l = legs[0];
    const dl = Math.max(0, st.legs[0].delayMin ?? 0);
    const late = dl ? ` (zpoždění +${dl} min)` : "";
    // čas, se kterým opravdu počítáme: skutečný odjezd se zpožděním, jízdní řád v závorce
    const when = dl ? `${formatClock(l.departure + dl * 60_000)} (jízdní řád ${formatClock(l.departure)})` : formatClock(l.departure);
    if (ph.atStop) return { title: `${VEH[l.mode]} ${l.line} stojí na zastávce – nastup!`, sub: `${l.fromStopName}${plat(0)} · směr ${l.headsign}${late}`, tone: "warn" };
    if (ph.depInMin < -0.5) return { title: "Vůz už odjel?", sub: `${l.line} měl odjet v ${formatClock(l.departure)}${late}. Jestli sedíš ve voze, klepni na „Už jedu“.`, tone: "warn" };
    // už stojíš na zastávce: kdy to přijede, ne „vyraz“
    if (ph.here) return { title: ph.depInMin < 0.5 ? `${VEH[l.mode]} ${l.line} je tu – nastup!` : `${l.line} je tu ${ph.depInMin < 1.5 ? "za minutu" : `za ${formatIn(ph.depInMin)}`}`, sub: `Jsi na zastávce ${l.fromStopName}${plat(0)} · směr ${l.headsign}${late}`, tone: ph.depInMin < 1.5 ? "warn" : "ok" };
    // stojíš na jiné zastávce, než odkud spoj jede: „vyraz“ mate – řekni, kam přejít
    const here = getHereStop();
    if (here && here.name !== l.fromStopName) {
      const t = ph.leaveInMin >= 2 ? `Přejdi na ${l.fromStopName} – stíháš` : ph.leaveInMin >= 0 ? `Přejdi hned na ${l.fromStopName}` : `Poklusem na ${l.fromStopName}`;
      return { title: t, sub: `${VEH[l.mode]} ${l.line} v ${when}${plat(0)} · ${ph.leaveInMin >= 0 ? `rezerva ${ph.leaveInMin} min` : "bude to těsné"}`, tone: ph.leaveInMin >= 2 ? "ok" : ph.leaveInMin >= 0 ? "warn" : "alert" };
    }
    // už jdeš (GPS se hýbe): „vyraz“ by mátlo – jen jestli to stíháš
    if (isMoving()) {
      if (ph.leaveInMin >= 2) return { title: `Jdeš na zastávku – stíháš`, sub: `Rezerva ${ph.leaveInMin} min · ${l.line} v ${when} z ${l.fromStopName}${plat(0)}`, tone: "ok" };
      if (ph.leaveInMin >= 0) return { title: "Přidej do kroku", sub: `${VEH[l.mode]} ${l.line} odjíždí ${inMin(ph.depInMin)} z ${l.fromStopName}${plat(0)}${late}`, tone: "warn" };
      return { title: "Poklusem – jinak ti to ujede", sub: `${VEH[l.mode]} ${l.line} odjíždí ${inMin(ph.depInMin)} z ${l.fromStopName}${plat(0)}${late}`, tone: "alert" };
    }
    if (ph.leaveInMin <= 0) return { title: "Vyraz teď!", sub: `${VEH[l.mode]} ${l.line} odjíždí ${inMin(ph.depInMin)} z ${l.fromStopName}${plat(0)}${late}`, tone: ph.leaveInMin < -1 ? "alert" : "warn" };
    return { title: `Vyraz ${inMin(ph.leaveInMin)}`, sub: `${VEH[l.mode]} ${l.line} v ${when} z ${l.fromStopName}${plat(0)}`, tone: "ok" };
  }
  if (ph.kind === "wait") {
    const l = legs[ph.leg];
    if (ph.atStop) return { title: `${l.line} stojí na zastávce – přestup!`, sub: `${l.fromStopName}${plat(ph.leg)} · směr ${l.headsign}`, tone: "warn" };
    return { title: `Přestup: ${l.line} ${inMin(ph.depInMin)}`, sub: `${l.fromStopName}${plat(ph.leg)} · směr ${l.headsign}`, tone: ph.depInMin < 1 ? "warn" : "info" };
  }
  if (ph.kind === "ride") {
    const l = legs[ph.leg];
    const last = ph.leg === legs.length - 1;
    const where = ph.toAlight !== null ? (ph.toAlight <= 1 ? "příští zastávka!" : `za ${ph.toAlight} ${stopsWord(ph.toAlight)}`) : inMin(ph.arrInMin);
    if (st.transfer && st.transfer.marginMin < 0) return { title: `Přestup na ${legs[st.transfer.leg].line} asi nestihneš`, sub: "Otevři detail – ukážu náhradní spojení.", tone: "alert" };
    return { title: `${last ? "Vystupuješ" : "Přestupuješ"} ${where}`, sub: `${l.line} → ${l.toStopName} v ${formatClock(l.arrival + Math.max(0, st.legs[ph.leg].delayMin ?? 0) * 60_000)}`, tone: ph.toAlight !== null && ph.toAlight <= 1 ? "warn" : "ok" };
  }
  if (ph.kind === "walk") return { title: "Pěšky do cíle", sub: `${trip.target?.name ?? legs[legs.length - 1].toStopName} · v cíli v ${formatClock(st.arrival)}`, tone: "ok" };
  return { title: "Jsi v cíli 🎉", sub: "Cesta se za chvíli uloží do statistik.", tone: "ok" };
}

const TONE = {
  ok: "from-emerald-600 to-emerald-700",
  warn: "from-amber-500 to-orange-600",
  alert: "from-red-600 to-rose-700",
  info: "from-sky-600 to-indigo-700",
};

/** Proužek probíhající cesty na úvodní obrazovce. */
export function TripBanner({ trip, state, onOpen }: { trip: ActiveTrip; state: TripState | null; onOpen: () => void }) {
  const t = phaseText(trip, state);
  return (
    <button type="button" onClick={onOpen} className={`flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r p-3.5 text-left text-white shadow-card transition active:scale-[.98] ${TONE[t.tone]}`}>
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
        <Navigation2 className="h-5 w-5" />
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-ping rounded-full bg-white/80" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-extrabold">{t.title}</span>
        <span className="block truncate text-xs text-white/80">{t.sub}</span>
      </span>
      <ChevronRight className="h-5 w-5 text-white/70" />
    </button>
  );
}

function Toggle({ on, onChange, Icon, label }: { on: boolean; onChange: (v: boolean) => void; Icon: typeof Sun; label: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} aria-pressed={on} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold transition ${on ? "bg-accent/10 text-accent" : "bg-card-2 text-muted"}`}>
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1">{label}</span>
      <span className={`h-2 w-2 rounded-full ${on ? "bg-accent" : "bg-muted/40"}`} />
    </button>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  api: TripApi;
  user: LatLon | null;
  now: number;
  alerts: Settings["alerts"];
  onAlerts: (a: Settings["alerts"]) => void;
  walkSpeedKmh: number;
  detour: number;
  style: string;
  onSwitch: (c: Connection) => void;
}

/** Probíhající cesta: co teď, kde je vůz, přestupy, budík a náhradní spojení. */
export function TripSheet({ open, onClose, api, user, now, alerts, onAlerts, walkSpeedKmh, detour, style, onSwitch }: Props) {
  const { trip, state } = api;
  const { accessible } = useMapPrefs();
  const [perm, setPerm] = useState<NotifyPermission>(() => (typeof window === "undefined" ? "unsupported" : notifyPermission()));
  const [reported, setReported] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const t = trip ? phaseText(trip, state) : null;
  const ph = state?.phase;
  const legs = trip?.connection.legs ?? [];
  const tr = state?.transfer;
  const miss = !!tr && tr.marginMin < 0;
  // náhrada: z přestupní zastávky do cíle, od chvíle, kdy tam dojedu
  const from = tr ? legs[tr.leg - 1] : null;
  const altUrl =
    open && miss && trip?.target && from
      ? `/api/connections?${new URLSearchParams({ from: from.toStopId, toLat: String(trip.target.lat), toLon: String(trip.target.lon), limit: "3", at: String(Math.round(tr!.arriveAt + 60_000)), speed: String(walkSpeedKmh), detour: String(detour), style, ...(accessible ? { acc: "1" } : {}), ...(trip.target.stops?.length ? { toStops: trip.target.stops.join(",") } : {}) })}`
      : null;
  const alts = useApi<ConnectionsResponse>(altUrl);
  const curLeg = ph && (ph.kind === "ride" || ph.kind === "wait") ? ph.leg : 0;
  const vehicleId = state?.legs[curLeg]?.vehicle?.id ?? trip?.vehicleIds[curLeg] ?? null;

  return (
    <BottomSheet
      open={open && !!trip}
      onClose={onClose}
      tall
      title={
        <span className="flex items-center gap-1.5">
          {legs.map((l, i) => (
            <LineBadge key={i} line={l.line} mode={l.mode} night={l.night} size="sm" />
          ))}
          <span className="ml-1 truncate">{trip?.target?.name ?? legs[legs.length - 1]?.toStopName}</span>
        </span>
      }
      subtitle={state ? `v cíli odhadem ${formatClock(state.arrival)}` : undefined}
      footer={
        <div className="flex gap-2">
          {trip && ph?.kind !== "done" && (
            <button
              type="button"
              className="btn-primary flex-1 px-2 text-sm"
              onClick={async () => {
                const url = shareUrl(encodeTrip(trip, state?.arrival ?? trip.connection.arrival, state?.legs.map((l) => l.vehicle?.id ?? null) ?? []));
                const text = `Jedu ${legs.map((l) => l.line).join(" → ")} do ${trip.target?.name ?? legs[legs.length - 1].toStopName}, tady mě uvidíš živě:`;
                try {
                  if (navigator.share) await navigator.share({ title: "Moje cesta MHD", text, url });
                  else {
                    await navigator.clipboard.writeText(`${text} ${url}`);
                    setShared(true);
                    window.setTimeout(() => setShared(false), 2500);
                  }
                } catch {
                  /* zrušeno */
                }
              }}
            >
              <Share2 className="h-4 w-4" /> {shared ? "Odkaz zkopírován" : "Sdílet živě"}
            </button>
          )}
          <button type="button" className="btn-soft flex-1 px-2 text-sm" onClick={() => (api.stop(), onClose())}>
            <X className="h-4 w-4" /> {ph?.kind === "done" || ph?.kind === "walk" ? "Jsem v cíli" : "Ukončit cestu"}
          </button>
        </div>
      }
    >
      {trip && t && (
        <div className="space-y-3">
          <div className={`rounded-2xl bg-gradient-to-br p-4 text-white shadow-card ${TONE[t.tone]}`} aria-live="polite">
            <p className="text-2xl font-extrabold leading-tight">{t.title}</p>
            <p className="mt-1 text-sm text-white/85">{t.sub}</p>
            {ph && (ph.kind === "go" || ph.kind === "wait") && (ph.depInMin < 3 || ph.atStop) && (
              <button type="button" onClick={() => api.markBoarded(ph.leg)} className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-white/20 px-3 py-2 text-sm font-bold">
                <Check className="h-4 w-4" /> Už jedu
              </button>
            )}
          </div>

          {ph?.kind === "go" && (
            <div className="card flex items-center gap-3 p-3">
              <Footprints className="h-5 w-5 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">Na zastávku ~{Math.max(0, Math.round(api.walkInfo?.min ?? trip.walkMin))} min</p>
                <p className="text-[11px] leading-snug text-muted">
                  {api.walkInfo?.fromGps ? "podle tvé polohy, vč. rezervy na cestu z budovy" : trip.walkManual ? "nastaveno ručně – pro tuhle zastávku si to pamatuji" : "bez přesné polohy – uprav, ať „Vyraz teď“ přijde včas"}
                </p>
              </div>
              <button type="button" className="btn-soft h-9 min-h-9 w-9 p-0 text-lg" aria-label="Méně minut" onClick={() => api.setWalk(Math.round(api.walkInfo?.min ?? trip.walkMin) - 1)}>
                −
              </button>
              <button type="button" className="btn-soft h-9 min-h-9 w-9 p-0 text-lg" aria-label="Více minut" onClick={() => api.setWalk(Math.round(api.walkInfo?.min ?? trip.walkMin) + 1)}>
                +
              </button>
            </div>
          )}

          {tr && tr.marginMin < 1 && (
            <div className={`rounded-2xl p-3 text-sm ${miss ? "bg-accent/10 text-accent" : "bg-warn/15 text-warn"}`}>
              <p className="flex items-center gap-1.5 font-bold">
                <OctagonAlert className="h-4 w-4" />
                {miss ? `Přestup na ${legs[tr.leg].line} nestihneš o ~${Math.ceil(-tr.marginMin)} min` : `Těsný přestup na ${legs[tr.leg].line} – přeběhni`}
              </p>
              <p className="mt-0.5 text-xs opacity-80">Počítám se zpožděním vozů a chůzí mezi nástupišti{legs[tr.leg].transferWalkMin ? ` (~${Math.round(legs[tr.leg].transferWalkMin!)} min)` : ""}.</p>
            </div>
          )}
          {miss && (
            <section className="space-y-2">
              <h3 className="px-1 text-sm font-bold text-muted">Náhradní spojení z {from?.toStopName}</h3>
              {alts.loading && <div className="h-24 animate-pulse rounded-2xl bg-card-2" />}
              {alts.data?.connections.slice(0, 3).map((c) => (
                <ConnectionCard key={c.id} connection={c} walkMin={0} now={now} user={user} showCatch={false} target={trip.target} onRide={() => onSwitch({ ...c, legs: [...legs.slice(0, tr!.leg), ...c.legs], transfers: tr!.leg + c.transfers, departure: legs[0].departure })} />
              ))}
              {alts.data && !alts.data.connections.length && <p className="card p-3 text-sm text-muted">{alts.data.message ?? "Náhradu se nepodařilo najít."}</p>}
            </section>
          )}

          <ol className="card divide-y divide-line/60 p-0">
            {legs.map((l, i) => {
              const live = state?.legs[i];
              const doneLeg = ph ? (ph.kind === "walk" || ph.kind === "done" ? true : "leg" in ph && i < ph.leg) : false;
              const current = ph && "leg" in ph && ph.leg === i;
              return (
                <li key={i} className={`flex items-start gap-3 p-3 ${doneLeg ? "opacity-55" : ""}`}>
                  <LineBadge line={l.line} mode={l.mode} night={l.night} size="md" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="truncate font-bold">
                      {formatClock(l.departure)} {l.fromStopName}
                      {l.fromPlatform?.code && <span className="font-normal text-muted"> · nást. {l.fromPlatform.code}</span>}
                    </p>
                    <p className="truncate text-muted">
                      → {formatClock(l.arrival)} {l.toStopName}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {live?.delayMin != null && <span className={`chip px-2 py-0.5 ${live.delayMin > 1 ? "bg-accent/10 text-accent" : "bg-ok/10 text-ok"}`}>{live.delayMin > 0 ? `+${live.delayMin} min` : "včas"}</span>}
                      {live?.vehicle && (
                        <span className="chip bg-card-2 px-2 py-0.5 text-muted">
                          vůz č. {live.vehicle.id}
                          {live.vehicle.lowFloor ? " · nízkopodlažní" : ""}
                        </span>
                      )}
                      {current && live?.toAlight != null && <span className="chip bg-ink px-2 py-0.5 text-bg">ještě {live.toAlight} {stopsWord(live.toAlight)}</span>}
                    </p>
                  </div>
                  {doneLeg && <Check className="h-5 w-5 shrink-0 text-ok" />}
                </li>
              );
            })}
            {trip.connection.walkToTargetMin > 0 && (
              <li className="flex items-center gap-2 p-3 text-xs text-muted">
                <Footprints className="h-4 w-4" /> pěšky do cíle ~{trip.connection.walkToTargetMin} min
              </li>
            )}
          </ol>

          {ph?.kind === "ride" && (
            <div className="card p-3">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <Users className="h-4 w-4 text-muted" /> Jak je ve voze plno?
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {([1, 2, 3] as CrowdLevel[]).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    className={`btn min-h-9 text-xs ${reported === `${ph.leg}-${lv}` ? "bg-ink text-bg" : "bg-card-2"}`}
                    onClick={() => {
                      reportCrowd(legs[ph.leg].line, lv);
                      setReported(`${ph.leg}-${lv}`);
                    }}
                  >
                    {lv === 1 ? "🙂" : lv === 2 ? "😐" : "😫"} {CROWD_LABEL[lv]}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-muted">{reported ? "Díky – příště odhadnu obsazenost této linky v tuhle dobu přesněji." : "Hlášení zpřesní odhad obsazenosti pro tebe (ukládá se jen v telefonu)."}</p>
            </div>
          )}

          <RouteMap key={`${trip.id}-${vehicleId}`} connection={trip.connection} user={user} target={trip.target} vehicleId={vehicleId} className="h-72 rounded-2xl" />

          <section className="card space-y-2 p-3">
            <p className="text-sm font-bold">Hlídání</p>
            <div className="grid grid-cols-1 gap-1.5">
              <Toggle on={alerts.alight} onChange={(v) => onAlerts({ ...alerts, alight: v })} Icon={AlarmClock} label="Budík zastávku před výstupem" />
              <Toggle on={alerts.transfer} onChange={(v) => onAlerts({ ...alerts, transfer: v })} Icon={OctagonAlert} label="Hlídat přestupy a hledat náhradu" />
              <Toggle on={alerts.keepAwake} onChange={(v) => onAlerts({ ...alerts, keepAwake: v })} Icon={Sun} label="Nechat displej svítit (spolehlivější)" />
            </div>
            {perm !== "granted" && perm !== "unsupported" && (
              <button type="button" className="btn-soft min-h-10 w-full text-sm" onClick={() => askNotify().then(setPerm)}>
                <BellRing className="h-4 w-4" /> {perm === "denied" ? "Notifikace jsou zakázané v nastavení telefonu" : "Povolit notifikace"}
              </button>
            )}
            <p className="text-[11px] leading-snug text-muted">
              Upozorním vibrací, zvukem{perm === "granted" ? " a notifikací" : ""}, dokud je BrnoGo otevřené nebo běží na pozadí. Když telefon aplikaci úplně uspí (hlavně iPhone se zhasnutým displejem), upozornění nepřijde – proto je tu volba „Nechat displej svítit“.
            </p>
          </section>
        </div>
      )}
    </BottomSheet>
  );
}
