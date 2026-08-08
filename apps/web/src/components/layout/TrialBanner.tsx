"use client";

/**
 * TrialBanner — banner discreto que muestra los días restantes de prueba.
 *
 * Se renderiza como Client Component para calcular los días restantes en el
 * cliente (evita problemas de hidratación con fechas relativas). Si `trialEndsAt`
 * es null o la fecha ya pasó, no renderiza nada.
 *
 * Accesibilidad: usa `aria-live="polite"` para que lectores de pantalla anuncien
 * el aviso sin interrumpir al usuario. El contenedor tiene `role="status"`.
 */

import { Clock } from "lucide-react";

/** Props del banner de trial. */
interface TrialBannerProps {
  /** Fecha ISO 8601 del fin del trial, o null si no aplica. */
  trialEndsAt: string | null;
}

/**
 * Calcula los días completos restantes hasta una fecha ISO 8601.
 *
 * @param isoDate fecha ISO 8601 de expiración
 * @param nowMs marca de tiempo actual en ms
 * @returns días restantes (entero, mínimo 0)
 */
function daysRemaining(isoDate: string, nowMs: number): number {
  const endMs = new Date(isoDate).getTime();
  const diffMs = endMs - nowMs;
  return diffMs > 0 ? Math.ceil(diffMs / (1000 * 60 * 60 * 24)) : 0;
}

/**
 * Banner de días restantes de prueba.
 *
 * @param props fecha de expiración del trial
 * @returns el banner si hay días restantes, o null si no aplica
 */
export function TrialBanner({ trialEndsAt }: TrialBannerProps): JSX.Element | null {
  // Sin fecha de trial: no mostrar nada.
  if (!trialEndsAt) {
    return null;
  }

  const days = daysRemaining(trialEndsAt, Date.now());

  // Trial ya expirado: no mostrar el banner (el usuario verá el CTA de upgrade).
  if (days <= 0) {
    return null;
  }

  const label =
    days === 1
      ? "Te queda 1 día de prueba"
      : `Te quedan ${days} días de prueba`;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={label}
      className="flex items-center justify-center gap-2 bg-primary/10 px-4 py-2 text-sm font-medium text-primary"
    >
      <Clock aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span>{label}</span>
      <a
        href="/config"
        className="ml-2 underline underline-offset-2 transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        aria-label="Ir a configuración para mejorar el plan"
      >
        Mejorar plan
      </a>
    </div>
  );
}
