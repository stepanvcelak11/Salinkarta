import type { Mode } from "@/lib/types";

const BG: Record<Mode, string> = { tram: "bg-tram", trolleybus: "bg-trolley", bus: "bg-bus" };

/** Číslo linky v barvách DPMB: šalina červená, trolejbus zelená, autobus modrá, noční tmavě modrá. */
export function LineBadge({ line, mode, night = false, size = "md" }: { line: string; mode: Mode; night?: boolean; size?: "xs" | "sm" | "md" | "lg" }) {
  const sizes = {
    xs: "min-w-6 h-5 text-[11px] px-1 rounded-md",
    sm: "min-w-7 h-6 text-xs px-1.5 rounded-md",
    md: "min-w-9 h-8 text-sm px-2 rounded-lg",
    lg: "min-w-11 h-10 text-lg px-2.5 rounded-xl",
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center font-extrabold tabular-nums leading-none text-white ${night ? "bg-night" : BG[mode]} ${sizes[size]}`}
      aria-label={`${night ? "noční " : ""}linka ${line}`}
    >
      {line}
    </span>
  );
}
