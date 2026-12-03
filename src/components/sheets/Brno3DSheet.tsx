"use client";

import dynamic from "next/dynamic";
import { TramFront } from "lucide-react";
import { useEffect, useState } from "react";
import type { LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { PlacePicker } from "../PlacePicker";

const Map3D = dynamic(() => import("../Map3D").then((m) => m.Map3D), { ssr: false, loading: () => <div className="h-[68dvh] animate-pulse rounded-2xl bg-card-2" /> });

const TramSimulator = dynamic(() => import("../TramSimulator").then((m) => m.TramSimulator), { ssr: false });

const BRNO_CENTER: LatLon = { lat: 49.1951, lon: 16.6068 };

interface Props {
  open: boolean;
  onClose: () => void;
  stops: Stop[];
  start: Stop | null;
  user: LatLon | null;
}

/** Samostatná sekce: 3D model Brna s vymodelovanými zastávkami. */
export function Brno3DSheet({ open, onClose, stops, start, user }: Props) {
  const [sim, setSim] = useState(false);
  const [focus, setFocus] = useState<{ name: string } & LatLon>(start ?? { ...BRNO_CENTER, name: "Brno" });
  useEffect(() => {
    if (open && start) setFocus(start);
  }, [open, start]);

  return (
    <BottomSheet open={open} onClose={onClose} tall title="Brno ve 3D" subtitle={`Zastávka ${focus.name} – budovy, terén a zastávky v prostoru`}>
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <PlacePicker label="" value={focus.name} stops={stops} position={user} stopsOnly buttonText="Přeletět na jinou zastávku…" onPick={(p) => setFocus({ name: p.name, lat: p.lat, lon: p.lon })} />
          </div>
          <button type="button" className="btn-soft shrink-0 justify-center" onClick={() => setSim(true)}>
            <TramFront className="h-4 w-4 text-accent" /> Řídit šalinu – autoškola
          </button>
        </div>
        {open && !sim && <Map3D stops={stops} focus={focus} user={user} className="h-[68dvh] [@media(max-height:600px)]:h-[calc(100dvh-8.5rem)]" />}
        {sim && <TramSimulator user={user} onClose={() => setSim(false)} />}
      </div>
    </BottomSheet>
  );
}
