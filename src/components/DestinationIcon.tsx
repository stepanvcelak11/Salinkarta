import { Briefcase, GraduationCap, Heart, Home, ShoppingBag, Star, TrainFront, Dumbbell } from "lucide-react";
import type { DestinationIcon as IconName } from "@/lib/settings";

const MAP = { home: Home, work: Briefcase, school: GraduationCap, station: TrainFront, shop: ShoppingBag, heart: Heart, star: Star, sport: Dumbbell };

export const ICON_LABELS: Record<IconName, string> = {
  home: "Domov",
  work: "Práce",
  school: "Škola",
  station: "Nádraží",
  shop: "Nákup",
  heart: "Srdcovka",
  star: "Oblíbené",
  sport: "Sport",
};

export function DestinationIcon({ icon, className = "h-6 w-6" }: { icon: IconName; className?: string }) {
  const Cmp = MAP[icon] ?? Star;
  return <Cmp className={className} aria-hidden />;
}
