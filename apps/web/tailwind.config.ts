import type { Config } from "tailwindcss";

/**
 * Config Tailwind de la app web MEDEX — Design System "Clinical Minimal".
 *
 * Define los tokens semánticos de color (fondo/surface/border/text/primary y
 * severidades de interacción) y mapea las fuentes:
 *   - `font-sans`    → Inter  (cuerpo)        vía var(--font-inter)
 *   - `font-display` → Lexend (titulares/UI)  vía var(--font-lexend)
 *
 * Incluye el contenido de @medex/ui para que sus clases no se purguen.
 */
const config: Config = {
  darkMode: "class",
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // --- Tokens semánticos — se leen desde las CSS vars para soportar tema claro/oscuro.
        // Los valores de las vars se definen en globals.css (:root = claro, .dark = oscuro).
        background: "var(--color-background)",
        surface: {
          DEFAULT: "var(--color-surface)",
          elevated: "var(--color-surface-elevated)",
        },
        border: "var(--color-border)",
        text: {
          DEFAULT: "var(--color-text)",
          muted: "var(--color-text-muted)",
        },
        primary: {
          DEFAULT: "var(--color-primary)",
          hover: "var(--color-primary-hover)",
        },
        // --- Severidad de interacciones farmacológicas ---
        severity: {
          none: "var(--color-severity-none)",
          mild: "var(--color-severity-mild)",
          moderate: "var(--color-severity-moderate)",
          severe: "var(--color-severity-severe)",
          contraindicated: "var(--color-severity-contraindicated)",
        },
      },
      fontFamily: {
        // Cuerpo → Inter; Titulares/UI → Lexend.
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-lexend)", "var(--font-inter)", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
