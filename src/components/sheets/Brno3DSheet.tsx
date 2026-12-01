"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { LatLon, Stop } from "@/lib/types";
import { BottomSheet } from "../BottomSheet";
import { PlacePicker } from "../PlacePicker";

const Map3D = dynamic(() => import("../Map3D").then((m) => m.Map3D), { ssr: false, loading: () => <div className="h-[68dvh] animate-pulse rounded-2xl bg-card-2" /> });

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
  const [focus, setFocus] = useState<{ name: string } & LatLon>(start ?? { ...BRNO_CENTER, name: "Brno" });
  useEffect(() => {
    if (open && start) setFocus(start);
  }, [open, start]);

  return (
    <BottomSheet open={open} onClose={onClose} tall title="Brno ve 3D" subtitle={`Zastávka ${focus.name} – budovy, terén a zastávky v prostoru`}>
      <div className="space-y-3">
        <PlacePicker label="" value={focus.name} stops={stops} position={user} stopsOnly buttonText="Přeletět na jinou zastávku…" onPick={(p) => setFocus({ name: p.name, lat: p.lat, lon: p.lon })} />
        {open && <Map3D stops={stops} focus={focus} user={user} />}
      </div>
    </BottomSheet>
  );
}
