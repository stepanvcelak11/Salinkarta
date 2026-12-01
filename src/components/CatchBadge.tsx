import { catchVerdict } from "@/lib/catch";

/** Štítek „Stíhám to?“ – zelená / oranžová / šedá. */
export function CatchBadge({ departure, delayMin, walkMin, now }: { departure: number; delayMin: number | null; walkMin: number; now: number }) {
  const v = catchVerdict(departure, delayMin, walkMin, now);
  const cls =
    v.status === "relaxed"
      ? "bg-ok/15 text-ok"
      : v.status === "hurry"
        ? "bg-warn/15 text-warn animate-pulse2"
        : "bg-card-2 text-muted line-through";
  return (
    <span className={`chip ${cls}`} role="status">
      <span className={`h-2 w-2 rounded-full ${v.status === "relaxed" ? "bg-ok" : v.status === "hurry" ? "bg-warn" : "bg-muted"}`} aria-hidden />
      {v.label}
    </span>
  );
}
