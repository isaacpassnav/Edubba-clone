"use client";

/**
 * LandingPricingSection — sección de planes interactiva para la landing (`/`).
 *
 * Client Component porque mantiene estado de la card seleccionada.
 * Muestra los 3 tiers de Edubba con precios mensual y anual visibles al mismo
 * tiempo (igual que `/planes`). Las cards son seleccionables con click/teclado
 * (aria-pressed), y reaccionan con hover scale + borde primary al estar
 * seleccionadas. Respeta `prefers-reduced-motion` para los efectos de escala.
 *
 * CTA de cada card → `/registro` (onboarding-pago es fase 2).
 */

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Clock } from "lucide-react";
import {
  TIERS,
  formatPricePEN,
  getPriceCents,
  annualSavingsCents,
} from "@/lib/plans";
import { SIGNUP_ENABLED, SIGNUP_CTA_HREF } from "@/lib/featureFlags";
import type { PaidTier } from "@medex/types";

/**
 * Sección de planes para la landing page con cards interactivas seleccionables.
 *
 * @returns la sección `#planes` con grid de 3 cards y efectos de selección
 */
export function LandingPricingSection(): JSX.Element {
  /** Tier actualmente seleccionado por el usuario (destacado con ring-primary). */
  const [selected, setSelected] = useState<PaidTier | null>(null);

  return (
    <section
      id="planes"
      aria-labelledby="planes-title"
      className="border-t border-border bg-background px-4 py-20 sm:px-6"
    >
      <div className="mx-auto w-full max-w-6xl">
        {/* Encabezado de la sección */}
        <div className="mx-auto max-w-2xl text-center">
          <h2
            id="planes-title"
            className="font-display text-3xl font-semibold tracking-tight text-text sm:text-4xl"
          >
            Planes para cada etapa
          </h2>
          <p className="mt-4 text-base leading-relaxed text-text-muted">
            Todos los planes incluyen{" "}
            <span className="font-medium text-text">7 días de prueba gratuita</span>{" "}
            con acceso total. Sin cargo hasta que el trial expire.
          </p>
        </div>

        {/* Grid de cards — 3 columnas en lg, 1 en móvil */}
        <div
          className="mt-12 grid gap-6 lg:grid-cols-3 sm:grid-cols-1"
          aria-label="Planes disponibles"
        >
          {TIERS.map((tier) => {
            const Icon = tier.icon;
            const isRecommended = tier.id === "profesional";
            const isSelected = selected === tier.id;
            const monthlyCents = getPriceCents(tier.id, "monthly");
            const annualCents = getPriceCents(tier.id, "annual");
            const savings = annualSavingsCents(tier.id);

            return (
              <article
                key={tier.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Plan ${tier.label}${isSelected ? " — seleccionado" : ""}`}
                onClick={() => setSelected(isSelected ? null : tier.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected(isSelected ? null : tier.id);
                  }
                }}
                className={[
                  "relative flex flex-col rounded-2xl border bg-surface p-6",
                  "cursor-pointer select-none outline-none",
                  // Transición de escala — respetando motion-reduce.
                  "transition-transform motion-safe:hover:scale-[1.03]",
                  // Borde y sombra según estado.
                  isSelected
                    ? "ring-2 ring-primary border-primary shadow-lg shadow-primary/15"
                    : isRecommended
                      ? "border-primary shadow-md shadow-primary/10 hover:border-primary"
                      : "border-border hover:border-primary/50",
                  // Focus visible para accesibilidad de teclado.
                  "focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                ].join(" ")}
              >
                {/* Badge de tier */}
                {tier.badge !== null && (
                  <span
                    className={`absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-0.5 text-xs font-semibold ${
                      isRecommended
                        ? "bg-primary text-background"
                        : "border border-border bg-surface-elevated text-text-muted"
                    }`}
                  >
                    {tier.badge}
                  </span>
                )}

                {/* Encabezado: icono + nombre */}
                <div className="flex items-center gap-2">
                  <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-primary" />
                  <h3 className="font-display text-base font-semibold text-text">
                    {tier.label}
                  </h3>
                </div>

                {/* Precios: mensual y anual visibles simultáneamente */}
                <div className="mt-4 space-y-2">
                  {/* Precio mensual */}
                  <div>
                    <span className="font-display text-2xl font-bold text-text">
                      {formatPricePEN(monthlyCents)}
                    </span>
                    <span className="ml-1 text-xs text-text-muted">/mes</span>
                  </div>

                  {/* Precio anual con badge de ahorro */}
                  <div className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <span className="font-display text-lg font-bold text-primary">
                          {formatPricePEN(annualCents)}
                        </span>
                        <span className="ml-1 text-xs text-primary/80">/año</span>
                      </div>
                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
                        Ahorrás {formatPricePEN(savings)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-primary/70">
                      Equivale a {formatPricePEN(Math.round(annualCents / 12))}/mes · plan anual
                    </p>
                  </div>
                </div>

                {/* Lista de beneficios */}
                <ul
                  className="mt-5 flex-1 space-y-2 text-sm text-text-muted"
                  aria-label={`Beneficios del plan ${tier.label}`}
                >
                  {tier.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-2">
                      <CheckCircle2
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                      />
                      <span>{bullet}</span>
                    </li>
                  ))}
                  {/* Próximamente — solo Ilimitado, sin fecha comprometida */}
                  {tier.id === "ilimitado" && (
                    <li className="flex items-start gap-2 opacity-60">
                      <Clock
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0 text-text-muted"
                      />
                      <span>
                        <em>En evaluación (sin fecha comprometida):</em> repositorio
                        de casos e integración IA
                      </span>
                    </li>
                  )}
                </ul>

                {/* CTA — registro si el signup está abierto; si no, login (beta cerrada). */}
                <Link
                  href={SIGNUP_CTA_HREF}
                  aria-label={
                    SIGNUP_ENABLED
                      ? `Crear cuenta y probar el plan ${tier.label} gratis 7 días`
                      : "Iniciar sesión"
                  }
                  onClick={(e) => e.stopPropagation()}
                  className={[
                    "mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium",
                    "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    isRecommended
                      ? "bg-primary text-background hover:bg-primary-hover"
                      : "border border-primary bg-transparent text-primary hover:bg-primary/10",
                  ].join(" ")}
                >
                  {SIGNUP_ENABLED ? "Empezar" : "Iniciar sesión"}
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </article>
            );
          })}
        </div>

        {/* CTA principal de la sección — trial 7 días (oculto en beta cerrada). */}
        {SIGNUP_ENABLED && (
          <div className="mt-10 flex justify-center">
            <Link
              href="/registro"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-8 text-base font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Probar 7 días gratis
              <ArrowRight aria-hidden="true" className="h-5 w-5" />
            </Link>
          </div>
        )}

        {/* Nota legal de precios */}
        <p className="mt-6 text-center text-xs text-text-muted">
          Los precios son referenciales en soles (PEN). Podés cancelar en cualquier
          momento desde tu configuración.
        </p>
      </div>
    </section>
  );
}
