import type { Mode } from "@/lib/types";

const BG: Record<Mode, string> = { tram: "bg-tram", trolleybus: "bg-trolley", bus: "bg-bus" };

/** Číslo linky v barvách DPMB: šalina červená, trolejbus zelená, autobus modrá, noční tmavě modrá. */
export function LineBadge({ line, mode, night = false, size = "md" }: { line: string; mode: Mode; night?: boolean; size?: "sm" | "md" | "lg" }) {
  const sizes = { sm: "min-w-7 h-6 text-xs px-1.5", md: "min-w-9 h-8 text-base px-2", lg: "min-w-14 h-12 text-2xl px-3" };
  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg font-extrabold tabular-nums text-white ${night ? "bg-night ring-1 ring-white/20" : BG[mode]} ${sizes[size]} ${mode === "tram" && !night ? "" : ""}`}
      aria-label={`${night ? "noční " : ""}linka ${line}`}
    >
      {line}
    </span>
  );
}
