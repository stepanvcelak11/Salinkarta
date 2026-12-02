"use client";

import { Accessibility, ArrowLeft, ArrowRight, Briefcase, Check, Footprints, GraduationCap, House, Sparkles } from "lucide-react";
import { useState } from "react";
import { PlacePicker, type PickedPlace } from "./PlacePicker";
import type { Destination, Settings } from "@/lib/settings";
import type { LatLon, Stop } from "@/lib/types";

interface Props {
  settings: Settings;
  stops: Stop[];
  position: LatLon | null;
  onDone: (s: Settings) => void;
}

const SPEEDS = [
  { v: 4, label: "Pomalu", hint: "s kočárkem, v klidu" },
  { v: 4.8, label: "Normálně", hint: "běžná chůze" },
  { v: 5.6, label: "Rychle", hint: "svižně" },
] as const;
const BUFFERS = [0, 1, 2, 3, 5];

/** Úvodní průvodce při prvním spuštění: domov, práce/škola, jak rychle chodíš. */
export function Onboarding({ settings, stops, position, onDone }: Props) {
  const [step, setStep] = useState(0);
  const findRole = (r: Destination["role"]) => settings.destinations.find((d) => d.role === r);
  const [home, setHome] = useState<PickedPlace | null>(null);
  const [work, setWork] = useState<PickedPlace | null>(null);
  const [workKind, setWorkKind] = useState<"work" | "school">("work");
  const [speed, setSpeed] = useState(settings.walkSpeedKmh);
  const [buffer, setBuffer] = useState(settings.exitBufferMin || 2);
  const [accessible, setAccessible] = useState(settings.accessible);

  const finish = (skip = false) => {
    if (skip) return onDone({ ...settings, onboarded: true });
    const dests = settings.destinations.map((d) => {
      const p = d.role === "home" ? home : d.role === "work" ? work : null;
      if (!p) return d;
      return {
        ...d,
        placeName: p.name,
        lat: p.lat,
        lon: p.lon,
        stops: p.stopId ? [{ id: p.stopId, name: p.name }] : [],
        ...(d.role === "work" ? { label: workKind === "school" ? "Škola" : "Práce", icon: workKind === "school" ? ("school" as const) : ("work" as const) } : {}),
      };
    });
    onDone({ ...settings, destinations: dests, walkSpeedKmh: speed, exitBufferMin: buffer, accessible, onboarded: true });
  };

  const STEPS = 4;
  const dots = (
    <div className="flex justify-center gap-1.5" aria-label={`Krok ${step + 1} ze ${STEPS + 1}`}>
      {Array.from({ length: STEPS + 1 }, (_, i) => (
        <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-6 bg-accent" : "w-1.5 bg-line"}`} />
      ))}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-bg pt-safe" role="dialog" aria-modal="true" aria-labelledby="onb-title">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col overflow-y-auto px-5 pb-4 pt-6">
        {dots}
        {step === 0 && (
          <div className="flex flex-1 flex-col justify-center text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-accent text-white shadow-card">
              <Sparkles className="h-10 w-10" />
            </div>
            <h1 id="onb-title" className="mt-5 text-3xl font-extrabold">Vítej v BrnoGo</h1>
            <p className="mt-2 text-[15px] text-muted">
              Šaliny, trolejbusy a busy po Brně – kdy vyrazit, co ti jede a kde zrovna je. Nastavíme to na tebe za půl minuty.
            </p>
          </div>
        )}
        {step === 1 && (
          <div className="mt-8 space-y-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <House className="h-6 w-6" />
            </span>
            <h1 id="onb-title" className="text-2xl font-extrabold">Kde bydlíš?</h1>
            <p className="text-sm text-muted">Stačí nejbližší zastávka nebo místo. Podle toho ti ukážu spoje domů a poslední noční rozjezd.</p>
            <PlacePicker label="" value={home?.name ?? ""} stops={stops} position={position} onPick={setHome} buttonText={home ? undefined : "Najdi zastávku nebo místo…"} />
            {!home && <p className="text-xs text-muted">Teď nastaveno: {findRole("home")?.placeName ?? "—"}</p>}
          </div>
        )}
        {step === 2 && (
          <div className="mt-8 space-y-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-bus/15 text-bus">
              {workKind === "school" ? <GraduationCap className="h-6 w-6" /> : <Briefcase className="h-6 w-6" />}
            </span>
            <h1 id="onb-title" className="text-2xl font-extrabold">Kam jezdíš nejčastěji?</h1>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-card-2 p-1" role="radiogroup">
              {(["work", "school"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={workKind === k} onClick={() => setWorkKind(k)} className={`btn min-h-11 ${workKind === k ? "bg-card shadow-card" : "text-muted"}`}>
                  {k === "work" ? "Práce" : "Škola"}
                </button>
              ))}
            </div>
            <PlacePicker label="" value={work?.name ?? ""} stops={stops} position={position} onPick={setWork} buttonText={work ? undefined : "Najdi zastávku nebo místo…"} />
            <p className="text-xs text-muted">Ráno dám tenhle cíl nahoru, odpoledne Domů. Další cíle si přidáš v Nastavení.</p>
          </div>
        )}
        {step === 3 && (
          <div className="mt-8 space-y-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ok/15 text-ok">
              <Footprints className="h-6 w-6" />
            </span>
            <h1 id="onb-title" className="text-2xl font-extrabold">Jak chodíš?</h1>
            <div className="grid grid-cols-3 gap-2">
              {SPEEDS.map((s) => (
                <button key={s.v} type="button" aria-pressed={speed === s.v} onClick={() => setSpeed(s.v)} className={`rounded-2xl border p-3 text-left transition ${speed === s.v ? "border-accent bg-accent/10" : "border-line bg-card"}`}>
                  <span className="block text-sm font-bold">{s.label}</span>
                  <span className="block text-[11px] text-muted">{s.hint}</span>
                </button>
              ))}
            </div>
            <div>
              <p className="text-sm font-bold">Než vyjdeš z domu (výtah, boty, zamknout…)</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {BUFFERS.map((b) => (
                  <button key={b} type="button" aria-pressed={buffer === b} onClick={() => setBuffer(b)} className={`btn min-h-10 px-4 text-sm ${buffer === b ? "bg-accent text-white" : "bg-card-2"}`}>
                    {b === 0 ? "hned" : `+${b} min`}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted">Připočtu to k chůzi na zastávku, aby „Vyraz teď“ přišlo včas.</p>
            </div>
            <button type="button" role="switch" aria-checked={accessible} onClick={() => setAccessible((a) => !a)} className="flex w-full items-center gap-3 rounded-2xl bg-card-2 p-3 text-left">
              <Accessibility className="h-5 w-5 shrink-0 text-bus" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Bezbariérově</span>
                <span className="block text-xs text-muted">Kočárek, vozík, hůl – víc času na přestupy a varování před schody do vozu.</span>
              </span>
              <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${accessible ? "bg-ok" : "bg-line"}`} aria-hidden>
                <span className={`h-5 w-5 rounded-full bg-white shadow transition ${accessible ? "translate-x-5" : ""}`} />
              </span>
            </button>
          </div>
        )}
        {step === 4 && (
          <div className="flex flex-1 flex-col justify-center text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-ok text-white shadow-card">
              <Check className="h-10 w-10" />
            </div>
            <h1 id="onb-title" className="mt-5 text-2xl font-extrabold">Hotovo!</h1>
            <ul className="mx-auto mt-3 max-w-xs space-y-2 text-left text-sm text-muted">
              <li>📍 Povol polohu – najdu nejbližší zastávku sám.</li>
              <li>🚋 U spoje klepni na <b className="text-ink">„Jedu tímto“</b> – řeknu ti, kdy vyrazit a kdy vystoupit.</li>
              <li>🗺️ Klepni na vůz v mapě – uvidíš, co je to za šalinu.</li>
              <li>⚙️ Vše ostatní (vzhled, lišta, upozornění) najdeš v Nastavení.</li>
            </ul>
          </div>
        )}
      </div>
      <div className="mx-auto flex w-full max-w-md items-center gap-2 px-5 pb-safe pt-2">
        {step === 0 ? (
          <button type="button" onClick={() => finish(true)} className="btn min-h-12 px-4 text-sm text-muted">
            Přeskočit
          </button>
        ) : (
          <button type="button" onClick={() => setStep((s) => s - 1)} className="btn-soft min-h-12 w-12 px-0" aria-label="Zpět">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <button type="button" onClick={() => (step === STEPS ? finish() : setStep((s) => s + 1))} className="btn-primary min-h-12 flex-1 text-base">
          {step === 0 ? "Začít" : step === STEPS ? "Pustit se do toho" : (step === 1 && !home) || (step === 2 && !work) ? "Teď ne, dál" : "Dál"}
          {step < STEPS && <ArrowRight className="h-5 w-5" />}
        </button>
      </div>
    </div>
  );
}
