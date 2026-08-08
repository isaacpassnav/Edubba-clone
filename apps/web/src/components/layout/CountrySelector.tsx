"use client";

/**
 * Selector de país (PE/AR/CO/MX) — placeholder visual de la home.
 *
 * Controla la localización de nombres comerciales. Por ahora es un <select>
 * nativo con estado local (default PE); más adelante se conectará al contexto
 * de país de la app y filtrará marcas por país.
 */

import { useState, type ChangeEvent } from "react";
import { Globe } from "lucide-react";
import type { Country } from "@medex/types";

/** Países disponibles con su etiqueta visible y abreviación de 3 letras. */
const COUNTRIES: ReadonlyArray<{ code: Country; label: string; abbr: string }> = [
  { code: "PE", label: "Perú", abbr: "PER" },
  { code: "AR", label: "Argentina", abbr: "ARG" },
  { code: "CO", label: "Colombia", abbr: "COL" },
  { code: "MX", label: "México", abbr: "MEX" },
];

/** Props de `CountrySelector`. */
interface CountrySelectorProps {
  /**
   * Presentación:
   *   - `"pill"` (default): pastilla con borde, para barras superiores.
   *   - `"menu"`: fila estilo ítem de menú (Globe + "País" + select), para ir
   *     dentro del menú de usuario.
   */
  variant?: "pill" | "menu";
}

/**
 * Selector de país para la localización de nombres comerciales.
 *
 * @param props variante de presentación (pill | menu)
 * @returns control de país (placeholder, default PE)
 */
export function CountrySelector({
  variant = "pill",
}: CountrySelectorProps = {}): JSX.Element {
  const [country, setCountry] = useState<Country>("PE");

  /** Actualiza el país seleccionado (placeholder: aún no propaga). */
  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    // TODO(frontend): propagar al contexto de país y refiltrar marcas.
    setCountry(event.target.value as Country);
  }

  // Variante de fila de menú: muestra el país completo + abreviación, ej. "Perú (PER)".
  // Sin la palabra "País" (el contexto —p. ej. la sección Región— ya lo deja claro).
  if (variant === "menu") {
    return (
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 px-4 py-2.5 text-sm text-text transition-colors hover:bg-surface">
        <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-text-muted" />
        <span className="sr-only">Región para nombres comerciales</span>
        <select
          value={country}
          onChange={handleChange}
          aria-label="Seleccionar región"
          className="cursor-pointer bg-transparent pr-1 font-medium text-text focus:outline-none"
        >
          {COUNTRIES.map((item) => (
            <option key={item.code} value={item.code} className="bg-surface-elevated">
              {item.label} ({item.abbr})
            </option>
          ))}
        </select>
      </label>
    );
  }

  // Variante pill (default): pastilla compacta con borde para barras superiores
  // (muestra solo la abreviación de 2 letras por espacio).
  return (
    <label className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text-muted transition-colors focus-within:border-primary hover:text-text">
      <Globe aria-hidden="true" className="h-4 w-4" />
      <span className="sr-only">País para nombres comerciales</span>
      <select
        value={country}
        onChange={handleChange}
        aria-label="Seleccionar país"
        className="cursor-pointer bg-transparent pr-1 font-medium text-text focus:outline-none"
      >
        {COUNTRIES.map((item) => (
          <option key={item.code} value={item.code} className="bg-surface-elevated">
            {item.code}
          </option>
        ))}
      </select>
    </label>
  );
}
