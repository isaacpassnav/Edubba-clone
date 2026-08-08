"use client";

/**
 * ConfigPreferences — sección de preferencias en /config.
 *
 * Contiene cuatro sub-secciones en layout horizontal (desktop):
 *   1. Apariencia: ThemeToggle Claro / Oscuro.
 *   2. Idioma: select deshabilitado "Español" + etiqueta "Próximamente".
 *   3. Región: CountrySelector variant="menu" para PE/AR/CO/MX.
 *   4. Notificaciones: toggles deshabilitados + "Próximamente".
 *
 * Las funciones de Idioma y Notificaciones están DESHABILITADAS — marcadas
 * como "Próximamente" ya que no hay i18n ni sistema de notificaciones implementado.
 *
 * Accesibilidad:
 *   - Cada subsección tiene su propio labelledby.
 *   - Elementos deshabilitados tienen `aria-disabled="true"` y `disabled`.
 */

import { Globe, Bell } from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { CountrySelector } from "@/components/layout/CountrySelector";

/** Etiqueta "Próximamente" reutilizable para funciones no disponibles. */
function ComingSoonBadge(): JSX.Element {
  return (
    <span
      aria-label="Función próximamente disponible"
      className="rounded-md bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text-muted"
    >
      Próximamente
    </span>
  );
}

/**
 * Sección de preferencias del usuario (Apariencia, Idioma, Región, Notificaciones).
 *
 * @returns la sección de preferencias en layout de columnas
 */
export function ConfigPreferences(): JSX.Element {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {/* ---- Apariencia ---- */}
      <div aria-labelledby="pref-appearance-label" className="space-y-3">
        <p id="pref-appearance-label" className="text-xs font-semibold text-text-muted">
          Apariencia
        </p>
        <ThemeToggle />
      </div>

      {/* ---- Idioma — PRÓXIMAMENTE (sin i18n implementado) ---- */}
      <div aria-labelledby="pref-language-label" className="space-y-3">
        <div className="flex items-center gap-2">
          <p id="pref-language-label" className="text-xs font-semibold text-text-muted">
            Idioma
          </p>
          {/* TODO(i18n): habilitar cuando se implemente internacionalización */}
          <ComingSoonBadge />
        </div>
        <label className="flex items-center gap-2">
          <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-text-muted" />
          <select
            aria-label="Idioma de la interfaz (próximamente)"
            disabled
            defaultValue="es"
            className="cursor-not-allowed rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-text-muted opacity-60 focus:outline-none"
          >
            <option value="es">Español</option>
          </select>
        </label>
        <p className="text-xs text-text-muted">
          Solo español disponible por ahora.
        </p>
      </div>

      {/* ---- Región ---- */}
      <div aria-labelledby="pref-region-label" className="space-y-3">
        <p id="pref-region-label" className="text-xs font-semibold text-text-muted">
          Región
        </p>
        <p className="text-xs text-text-muted">
          País para nombres comerciales de fármacos.
        </p>
        {/* CountrySelector ya existente en variant="menu" — maneja su propio estado */}
        <div className="rounded-xl border border-border overflow-hidden">
          <CountrySelector variant="menu" />
        </div>
      </div>

      {/* ---- Notificaciones — PRÓXIMAMENTE ---- */}
      <div aria-labelledby="pref-notifications-label" className="space-y-3">
        <div className="flex items-center gap-2">
          <p id="pref-notifications-label" className="text-xs font-semibold text-text-muted">
            Notificaciones
          </p>
          {/* TODO(notifications): habilitar cuando se implemente el sistema de notificaciones */}
          <ComingSoonBadge />
        </div>

        {/* Toggle: Actualizaciones del sistema — DESHABILITADO */}
        <label className="flex cursor-not-allowed items-center justify-between gap-3 opacity-60">
          <span className="text-sm text-text-muted">Actualizaciones del sistema</span>
          <input
            type="checkbox"
            disabled
            aria-disabled="true"
            aria-label="Notificaciones de actualizaciones del sistema (próximamente)"
            defaultChecked
            className="h-4 w-4 rounded border-border accent-primary"
          />
        </label>

        {/* Toggle: Alertas y novedades — DESHABILITADO */}
        <label className="flex cursor-not-allowed items-center justify-between gap-3 opacity-60">
          <span className="flex items-center gap-2 text-sm text-text-muted">
            <Bell aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            Alertas y novedades
          </span>
          <input
            type="checkbox"
            disabled
            aria-disabled="true"
            aria-label="Notificaciones de alertas y novedades (próximamente)"
            className="h-4 w-4 rounded border-border accent-primary"
          />
        </label>
      </div>
    </div>
  );
}
