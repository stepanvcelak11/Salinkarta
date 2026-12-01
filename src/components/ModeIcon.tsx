import type { Mode } from "@/lib/types";

const LABEL: Record<Mode, string> = { tram: "Šalina", trolleybus: "Trolejbus", bus: "Autobus" };
const COLOR: Record<Mode, string> = { tram: "text-tram", trolleybus: "text-trolley", bus: "text-bus" };

export function modeLabel(mode: Mode): string {
  return LABEL[mode];
}

/** Ikona typu dopravy (šalina / trolejbus / autobus). */
export function ModeIcon({ mode, className = "h-5 w-5", colored = true }: { mode: Mode; className?: string; colored?: boolean }) {
  const common = {
    className: `${className} ${colored ? COLOR[mode] : ""}`,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    role: "img",
    "aria-label": LABEL[mode],
  };
  if (mode === "tram") {
    return (
      <svg {...common}>
        <path d="M9 2h6M12 2v3" />
        <rect x="5" y="5" width="14" height="14" rx="3" />
        <path d="M5 13h14M8 19l-2 3M16 19l2 3" />
        <path d="M8 16h.01M16 16h.01" strokeWidth={3} />
      </svg>
    );
  }
  if (mode === "trolleybus") {
    return (
      <svg {...common}>
        <path d="M8 6L11 1M12 6l3-5" />
        <rect x="4" y="6" width="16" height="13" rx="3" />
        <path d="M4 13h16M7 19v2M17 19v2" />
        <path d="M8 16h.01M16 16h.01" strokeWidth={3} />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="4" y="3" width="16" height="16" rx="3" />
      <path d="M4 11h16M7 19v2M17 19v2M9 6h6" />
      <path d="M8 15h.01M16 15h.01" strokeWidth={3} />
    </svg>
  );
}

export function ModeIcons({ modes, className }: { modes: Mode[]; className?: string }) {
  const order: Mode[] = ["tram", "trolleybus", "bus"];
  return (
    <span className="inline-flex items-center gap-0.5">
      {order
        .filter((m) => modes.includes(m))
        .map((m) => (
          <ModeIcon key={m} mode={m} className={className} />
        ))}
    </span>
  );
}
