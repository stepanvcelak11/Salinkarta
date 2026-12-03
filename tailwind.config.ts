import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  // tmavý motiv podle systému, nebo natvrdo z Nastavení (data-theme na <html>)
  darkMode: ["variant", ["@media (prefers-color-scheme: dark) { &:where(:root:not([data-theme=light]) *) }", "&:where([data-theme=dark] *)"]],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg) / <alpha-value>)",
        card: "rgb(var(--card) / <alpha-value>)",
        "card-2": "rgb(var(--card-2) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        muted: "rgb(var(--muted) / <alpha-value>)",
        line: "rgb(var(--line) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",
        tram: "#D8232A",
        trolley: "#00843A",
        bus: "#0A6CB7",
        night: "#24305E",
        ok: "rgb(var(--ok) / <alpha-value>)",
        warn: "rgb(var(--warn) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgb(0 0 0 / 0.04), 0 6px 20px -10px rgb(0 0 0 / 0.18)",
        sheet: "0 -8px 32px -8px rgb(0 0 0 / 0.35)",
        dock: "0 8px 30px -6px rgb(0 0 0 / 0.25), 0 2px 6px rgb(0 0 0 / 0.06)",
      },
      // plynulejší výchozí přechody (i pro scale/translate jako samostatné vlastnosti)
      transitionProperty: {
        DEFAULT: "color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, scale, translate, rotate, filter, backdrop-filter",
      },
      transitionTimingFunction: { DEFAULT: "cubic-bezier(.2,.8,.2,1)", spring: "cubic-bezier(.34,1.4,.64,1)" },
      transitionDuration: { DEFAULT: "200ms" },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "fade-up": { from: { opacity: "0", transform: "translateY(10px)" }, to: { opacity: "1", transform: "none" } },
        expand: { from: { opacity: "0", transform: "translateY(-6px)" }, to: { opacity: "1", transform: "none" } },
        "slide-down": { from: { transform: "translateY(-100%)", opacity: "0" }, to: { transform: "translateY(0)", opacity: "1" } },
        pulse2: { "0%,100%": { opacity: "1" }, "50%": { opacity: ".55" } },
      },
      animation: {
        "fade-in": "fade-in .25s cubic-bezier(.2,.8,.2,1)",
        "fade-up": "fade-up .45s cubic-bezier(.2,.8,.2,1) both",
        expand: "expand .3s cubic-bezier(.2,.8,.2,1) both",
        "slide-down": "slide-down .3s cubic-bezier(.2,.8,.2,1)",
        pulse2: "pulse2 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
