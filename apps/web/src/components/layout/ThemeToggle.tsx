"use client";

/**
 * ThemeToggle — control segmentado accesible para cambiar entre tema claro y oscuro.
 *
 * Diseño: dos botones con rol radiogroup (Claro / Oscuro), estilo "segmented control"
 * consistente con el design system "Clinical Minimal". El tema activo se indica
 * visualmente (fondo de superficie) y con `aria-pressed`.
 *
 * Accesibilidad:
 *   - `role="radiogroup"` + `role="radio"` con `aria-checked` en cada opción.
 *   - Navegación por teclado funcional (tab entre opciones).
 *   - Labels descriptivos para lectores de pantalla.
 */

import { Moon, Sun } from "lucide-react";
import { useTheme, type Theme } from "@/components/layout/ThemeProvider";

/** Opciones del toggle con sus etiquetas y sus iconos. */
const THEME_OPTIONS: ReadonlyArray<{
  value: Theme;
  label: string;
  Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
}> = [
  { value: "light", label: "Claro", Icon: Sun },
  { value: "dark", label: "Oscuro", Icon: Moon },
];

/**
 * Control segmentado Claro / Oscuro.
 *
 * @returns el segmented control de apariencia accesible
 */
export function ThemeToggle(): JSX.Element {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Preferencia de apariencia"
      className="inline-flex rounded-xl border border-border bg-surface-elevated p-0.5"
    >
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const isSelected = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-label={`Tema ${label}`}
            onClick={() => setTheme(value)}
            className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              isSelected
                ? "bg-surface text-text shadow-sm"
                : "text-text-muted hover:text-text"
            }`}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
