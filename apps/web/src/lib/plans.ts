/**
 * Datos puros de los planes de suscripción de Edubba.
 *
 * Exporta los tipos, el array de configuración de tiers y los helpers de precio.
 * Es el único lugar donde viven estas definiciones; tanto UpgradePlans (checkout)
 * como /planes (página pública informativa) los importan desde aquí.
 *
 * NO contiene lógica de Culqi ni de checkout — solo datos y helpers puros.
 */

import { Sparkles, Star, Zap } from "lucide-react";
import type { BillingInterval, PaidTier } from "@medex/types";
import { env } from "@/env";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/**
 * Configuración visual de un tier de plan.
 * Incluye metadata de display: label, bullets, badge e icono.
 */
export interface TierConfig {
  /** Identificador del tier para la API. */
  id: PaidTier;
  /** Nombre en español para mostrar. */
  label: string;
  /** Beneficios listados en la card. */
  bullets: string[];
  /** Badge lateral (null = sin badge). */
  badge: string | null;
  /** Icono del tier (componente lucide). */
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  /** Clase de borde para la card seleccionada / destacada. */
  highlightClass: string;
}

// ---------------------------------------------------------------------------
// Array de tiers
// ---------------------------------------------------------------------------

/**
 * Configuración estática de cada tier (labels, bullets, badges, icono).
 * El precio dinámico se calcula con `getPriceCents` desde las variables de entorno.
 */
export const TIERS: readonly TierConfig[] = [
  {
    id: "estudiante",
    label: "Estudiante",
    badge: null,
    icon: Sparkles,
    highlightClass: "border-border",
    bullets: [
      "Búsquedas ilimitadas de fármacos",
      "+1.000 fichas en español",
      "Calculadoras clínicas",
      "Escalas validadas",
      "Verificador de interacciones",
      "Actualizaciones de sistema y medicamentos",
    ],
  },
  {
    id: "profesional",
    label: "Profesional",
    badge: "Recomendado",
    icon: Star,
    highlightClass: "border-primary",
    bullets: [
      "Todo lo de Estudiante",
      "Módulos exclusivos de tu profesión",
      "Psicofármacos y casos de tu especialidad",
      "Actualizaciones incluidas",
    ],
  },
  {
    id: "ilimitado",
    label: "Ilimitado",
    badge: "Mejor valor",
    icon: Zap,
    highlightClass: "border-primary/60",
    bullets: [
      "Todo de todas las profesiones",
      "Acceso completo a psicofármacos y casos de cada especialidad",
      "Prioridad en soporte",
    ],
  },
] as const;

// ---------------------------------------------------------------------------
// Helpers de precio
// ---------------------------------------------------------------------------

/**
 * Formatea un monto en céntimos a string legible (ej. 2990 → "S/ 29.90").
 *
 * @param cents monto en céntimos de PEN
 * @returns string formateado para mostrar al usuario
 */
export function formatPricePEN(cents: number): string {
  return `S/ ${(cents / 100).toFixed(2)}`;
}

/**
 * Obtiene el precio en céntimos para un tier e intervalo dados, desde las
 * variables de entorno validadas.
 *
 * @param tier tier de suscripción
 * @param interval intervalo de cobro
 * @returns precio en céntimos (entero)
 */
export function getPriceCents(tier: PaidTier, interval: BillingInterval): number {
  // Tabla de lookup: tier × interval → valor desde env validado.
  const priceMap: Record<PaidTier, Record<BillingInterval, number>> = {
    estudiante: {
      monthly: env.NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_MONTHLY,
      annual: env.NEXT_PUBLIC_PRICE_CENTS_ESTUDIANTE_ANNUAL,
    },
    profesional: {
      monthly: env.NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_MONTHLY,
      annual: env.NEXT_PUBLIC_PRICE_CENTS_PROFESIONAL_ANNUAL,
    },
    ilimitado: {
      monthly: env.NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_MONTHLY,
      annual: env.NEXT_PUBLIC_PRICE_CENTS_ILIMITADO_ANNUAL,
    },
  };
  return priceMap[tier][interval];
}

/**
 * Calcula el ahorro anual en céntimos vs pagar mensual × 12.
 *
 * @param tier tier de suscripción
 * @returns ahorro en céntimos (siempre >= 0)
 */
export function annualSavingsCents(tier: PaidTier): number {
  const monthly = getPriceCents(tier, "monthly");
  const annual = getPriceCents(tier, "annual");
  return monthly * 12 - annual;
}
