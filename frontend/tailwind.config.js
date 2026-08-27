/**
 * tailwind.config.js
 * ------------------
 * One deliberate dark theme (no light/dark toggle) — a monitoring/ops
 * dashboard reads best against a near-black canvas with layered card
 * surfaces. Every color is a CSS variable defined in src/index.css so the
 * palette has one source of truth and components never hardcode hex values.
 */
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        // Surfaces
        canvas: "var(--canvas)",
        surface: "var(--surface)",
        "surface-raised": "var(--surface-raised)",
        sidebar: "var(--sidebar)",
        border: "var(--border)",
        "border-strong": "var(--border-strong)",

        // Text hierarchy
        ink: "var(--text-primary)",
        subtle: "var(--text-secondary)",
        muted: "var(--text-muted)",

        // Primary accent (brand)
        accent: {
          DEFAULT: "var(--accent)",
          soft: "var(--accent-soft)",
          strong: "var(--accent-strong)",
        },

        // Status semantics — used consistently across badges/charts/dots
        status: {
          pending: "var(--status-pending)",
          "pending-soft": "var(--status-pending-soft)",
          running: "var(--status-running)",
          "running-soft": "var(--status-running-soft)",
          completed: "var(--status-completed)",
          "completed-soft": "var(--status-completed-soft)",
          failed: "var(--status-failed)",
          "failed-soft": "var(--status-failed-soft)",
          dead: "var(--status-dead)",
          "dead-soft": "var(--status-dead-soft)",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.02)",
        pop: "0 12px 32px rgba(0,0,0,0.45)",
      },
      borderRadius: {
        card: "14px",
      },
      keyframes: {
        "pulse-ring": {
          "0%": { transform: "scale(0.7)", opacity: "0.8" },
          "80%": { transform: "scale(1.8)", opacity: "0" },
          "100%": { transform: "scale(1.8)", opacity: "0" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in": {
          from: { transform: "translateX(100%)" },
          to: { transform: "translateX(0)" },
        },
      },
      animation: {
        "pulse-ring": "pulse-ring 1.6s cubic-bezier(0.2,0.6,0.4,1) infinite",
        "fade-in": "fade-in 0.2s ease-out",
        "slide-in": "slide-in 0.25s cubic-bezier(0.16,1,0.3,1)",
      },
    },
  },
  plugins: [],
};
