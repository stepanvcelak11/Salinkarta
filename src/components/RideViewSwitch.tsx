"use client";

import { Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import type { RideView } from "@/lib/map/liveLayer";

/** iOS chce povolení k senzoru natočení (jen po klepnutí); ostatní ho dají rovnou */
async function askOrientation(): Promise<boolean> {
  const D = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  if (!D) return false;
  if (typeof D.requestPermission !== "function") return true;
  try {
    return (await D.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

const VIEWS: { v: RideView; label: string; hint: string }[] = [
  { v: "driver", label: "Řidič", hint: "Pohled z místa řidiče" },
  { v: "third", label: "Zvenku", hint: "Pohled zvenku za vozem" },
  { v: "inside", label: "Uvnitř", hint: "Pohled dovnitř mezi cestující" },
];

/** Přepínač pohledu při jízdě s vozem (řidič / zvenku / uvnitř). */
export function RideViewSwitch({
  value,
  onChange,
  onZoom,
  onGyro,
  className = "",
}: {
  value: RideView;
  onChange: (v: RideView) => void;
  onZoom?: (d: number) => void;
  /** rozhlížení natáčením telefonu (řidič / uvnitř) */
  onGyro?: (on: boolean) => void;
  className?: string;
}) {
  const [gyro, setGyro] = useState(false);
  const [canGyro, setCanGyro] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    // jen telefon / tablet (dotyková obrazovka se senzorem natočení)
    setCanGyro("DeviceOrientationEvent" in window && window.matchMedia("(pointer: coarse)").matches);
  }, []);
  // ve 3. osobě rozhlížení telefonem nedává smysl – vypnout
  useEffect(() => {
    if (value === "third" && gyro) {
      setGyro(false);
      onGyro?.(false);
    }
  }, [value, gyro, onGyro]);
  const toggleGyro = async () => {
    if (gyro) {
      setGyro(false);
      onGyro?.(false);
      return;
    }
    if (!(await askOrientation())) {
      setNote("Telefon nepovolil senzor natočení.");
      return;
    }
    setNote(null);
    setGyro(true);
    onGyro?.(true);
  };
  return (
    <div className={`flex shrink-0 flex-wrap items-center gap-1 ${className}`}>
      <div
        role="radiogroup"
        aria-label="Pohled při jízdě"
        className="flex rounded-full bg-card-2 p-0.5"
      >
        {VIEWS.map(({ v, label, hint }) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            title={hint}
            onClick={() => onChange(v)}
            className={`min-h-7 rounded-full px-2 text-[11px] font-extrabold ${value === v ? "bg-accent text-white shadow-card" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {onGyro && canGyro && value !== "third" && (
        <button
          type="button"
          onClick={() => void toggleGyro()}
          aria-pressed={gyro}
          title={gyro ? "Vypnout rozhlížení telefonem" : "Rozhlížet se natáčením telefonu (střed = jak telefon držíš teď)"}
          className={`flex min-h-8 items-center gap-1 rounded-full px-2 text-[11px] font-extrabold ${gyro ? "bg-accent text-white" : "bg-card-2 text-muted"}`}
        >
          <Smartphone className="h-3.5 w-3.5" /> {gyro ? "Telefon" : "Telefonem"}
        </button>
      )}
      {note && <span className="basis-full text-[10px] font-semibold text-warn">{note}</span>}
      {/* zvenku jde pohled přiblížit (jinak také dvěma prsty nebo kolečkem) */}
      {onZoom && value === "third" && (
        <div className="flex rounded-full bg-card-2 p-0.5">
          <button
            type="button"
            aria-label="Přiblížit"
            onClick={() => onZoom(1)}
            className="min-h-7 w-7 rounded-full text-sm font-extrabold"
          >
            +
          </button>
          <button
            type="button"
            aria-label="Oddálit"
            onClick={() => onZoom(-1)}
            className="min-h-7 w-7 rounded-full text-sm font-extrabold"
          >
            −
          </button>
        </div>
      )}
    </div>
  );
}
