"use client";

/**
 * HubModulePicker — desplegable "Revisar módulo" del panel de administración.
 *
 * El revisor/admin elige qué módulo revisar; al seleccionar navega al hub de ese
 * módulo DENTRO de /admin (mantiene el header admin, no salta a la app clínica).
 *
 * Hoy solo Fármacos está activo. Los demás módulos aparecen deshabilitados
 * ("próximamente") porque su contenido aún vive en código, no en BD — habilitarlos
 * requiere moverlos a BD + un editor por tipo (ver roadmap del panel de revisión).
 */

import { useRouter } from "next/navigation";
import { Layers } from "lucide-react";

/** Definición de un módulo del hub de revisión. */
interface HubModule {
  value: string;
  label: string;
  href: string;
  enabled: boolean;
}

/**
 * Módulos del hub. Activos: Fármacos (producción, incluye psicofármacos vía el
 * filtro del buscador) y Traducción ENG→ESP (flujo independiente). El resto vive
 * en código y se habilitará al moverlo a BD.
 */
const MODULES: HubModule[] = [
  { value: "farmacos", label: "Fármacos", href: "/admin/farmacos", enabled: true },
  { value: "traduccion", label: "Traducción ENG→ESP", href: "/admin/revision", enabled: true },
  { value: "interacciones", label: "Interacciones (próximamente)", href: "", enabled: false },
  { value: "casos", label: "Casos (próximamente)", href: "", enabled: false },
  { value: "escalas", label: "Escalas (próximamente)", href: "", enabled: false },
  { value: "calculadoras", label: "Calculadoras (próximamente)", href: "", enabled: false },
];

/**
 * Desplegable de selección de módulo a revisar.
 *
 * @returns el selector accesible que navega al hub del módulo elegido
 */
export function HubModulePicker(): JSX.Element {
  const router = useRouter();

  /**
   * Navega al hub del módulo seleccionado.
   *
   * @param e evento de cambio del select
   */
  function handleChange(e: React.ChangeEvent<HTMLSelectElement>): void {
    const mod = MODULES.find((m) => m.value === e.target.value);
    if (mod?.enabled) {
      router.push(mod.href);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor="hub-module-picker"
        className="flex items-center gap-1.5 text-sm font-medium text-text-muted"
      >
        <Layers aria-hidden={true} className="h-4 w-4 shrink-0" />
        <span>Revisar módulo:</span>
      </label>
      <select
        id="hub-module-picker"
        defaultValue=""
        onChange={handleChange}
        className="rounded-xl border border-border bg-surface px-3 py-1.5 text-sm text-text focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
        aria-label="Seleccionar módulo a revisar"
      >
        <option value="" disabled>
          Elegir módulo...
        </option>
        {MODULES.map(({ value, label, enabled }) => (
          <option key={value} value={value} disabled={!enabled}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
