import { catchVerdict } from "@/lib/catch";
import { useMoving } from "@/hooks/useMoving";

const STYLE = {
  relaxed: { chip: "bg-ok/15 text-ok", dot: "bg-ok" },
  hurry: { chip: "bg-warn/15 text-warn animate-pulse2", dot: "bg-warn" },
  run: { chip: "bg-accent/15 text-accent animate-pulse2", dot: "bg-accent" },
  missed: { chip: "bg-card-2 text-muted", dot: "bg-muted" },
} as const;

/** Štítek „Stíhám to?“ – zelená / oranžová / červená / šedá. */
export function CatchBadge({ departure, delayMin, walkMin, now }: { departure: number; delayMin: number | null; walkMin: number; now: number }) {
  const moving = useMoving();
  const v = catchVerdict(departure, delayMin, walkMin, now, moving);
  const s = STYLE[v.status];
  return (
    <span className={`chip ${s.chip}`} role="status">
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden />
      {v.label}
    </span>
  );
}
