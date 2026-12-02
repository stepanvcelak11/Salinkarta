import type { Metadata } from "next";
import { Suspense } from "react";
import { SharedTripView } from "@/components/SharedTripView";

export const metadata: Metadata = {
  title: "Sdílená cesta · BrnoGo",
  description: "Kde právě je šalina, trolejbus nebo bus a kdy dorazí do cíle – živě.",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense>
      <SharedTripView />
    </Suspense>
  );
}
