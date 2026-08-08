/**
 * Página pública de planes — `/planes`.
 *
 * Muestra los 3 tiers de suscripción (Estudiante / Profesional / Ilimitado)
 * con precio mensual Y anual visibles, beneficios y badge. Versión informativa
 * sin checkout — el usuario se dirige al login/registro para iniciar su prueba.
 *
 * Server Component público — no requiere sesión.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";
import { TIERS, formatPricePEN, getPriceCents, annualSavingsCents } from "@/lib/plans";
import { SIGNUP_ENABLED, SIGNUP_CTA_HREF } from "@/lib/featureFlags";
import { DemoRequestWidget } from "@/components/demo/DemoRequestWidget";

export const metadata: Metadata = {
  title: "Planes y precios — Edubba",
  description:
    "Elige el plan Edubba que mejor se adapta a tu práctica. Estudiante, Profesional o Ilimitado — con 7 días de prueba gratuita.",
};

/**
 * Página pública de catálogo de planes.
 *
 * @returns la página `/planes`
 */
export default function PlanesPage(): JSX.Element {
  return (
    <div className="flex flex-col">
      {/* Header simple de la página pública */}
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Edubba
          </Link>
          <nav aria-label="Acciones principales" className="flex items-center gap-3">
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Iniciar sesión
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6">
        {/* Encabezado de la sección */}
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-text sm:text-4xl">
            Planes y precios
          </h1>
          <p className="mt-4 text-base leading-relaxed text-text-muted">
            Todos los planes incluyen{" "}
            <span className="font-medium text-text">7 días de prueba gratuita</span> con
            acceso total. Sin cargo hasta que el trial expire.
          </p>
        </div>

        {/* Grid de los 3 tiers */}
        <div
          className="mt-12 grid gap-6 sm:grid-cols-3"
          aria-label="Planes disponibles"
        >
          {TIERS.map((tier) => {
            const Icon = tier.icon;
            const isRecommended = tier.id === "profesional";
            const monthlyCents = getPriceCents(tier.id, "monthly");
            const annualCents = getPriceCents(tier.id, "annual");
            const savings = annualSavingsCents(tier.id);

            return (
              <article
                key={tier.id}
                aria-label={`Plan ${tier.label}`}
                className={`relative flex flex-col rounded-2xl border bg-surface p-6 transition-shadow ${
                  isRecommended
                    ? "border-primary shadow-md shadow-primary/10"
                    : tier.highlightClass
                }`}
              >
                {/* Badge de recomendado / mejor valor */}
                {tier.badge !== null && (
                  <span
                    className={`absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-0.5 text-xs font-semibold ${
                      isRecommended
                        ? "bg-primary text-background"
                        : "bg-surface-elevated border border-border text-text-muted"
                    }`}
                  >
                    {tier.badge}
                  </span>
                )}

                {/* Encabezado: icono + nombre */}
                <div className="flex items-center gap-2">
                  <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-primary" />
                  <h2 className="font-display text-base font-semibold text-text">
                    {tier.label}
                  </h2>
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

                  {/* Precio anual con ahorro */}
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
                        <em>En evaluación (sin fecha comprometida):</em> repositorio de
                        casos e integración IA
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
                  className={`mt-6 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isRecommended
                      ? "bg-primary text-background hover:bg-primary-hover"
                      : "border border-primary bg-transparent text-primary hover:bg-primary/10"
                  }`}
                >
                  {SIGNUP_ENABLED ? "Probar gratis 7 días" : "Iniciar sesión"}
                </Link>
              </article>
            );
          })}
        </div>

        {/* CTA de solicitud de prueba individual */}
        <div className="mt-10 flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface px-6 py-8 text-center sm:px-12">
          <p className="font-display text-lg font-semibold text-text">
            ¿Querés probar antes de suscribirte?
          </p>
          <p className="max-w-md text-sm leading-relaxed text-text-muted">
            Pedí una cuenta de prueba individual. Te la activamos en menos de 48 h,
            sin tarjeta ni compromiso.
          </p>
          <DemoRequestWidget
            buttonLabel="Solicita tu prueba gratis"
            buttonVariant="primary"
            className="mt-2"
          />
        </div>

        {/* Nota legal de precios */}
        <p className="mt-8 text-center text-xs text-text-muted">
          Los precios mostrados son de referencia. La facturación se realiza en soles (PEN)
          a través de la pasarela de pago. Puedes cancelar en cualquier momento desde
          tu configuración de cuenta.{" "}
          <Link href="/terminos" className="underline hover:text-text">
            Ver Términos y Condiciones.
          </Link>
        </p>

        {/* Nota IGV */}
        <p className="mt-2 text-center text-xs text-text-muted">
          Consulta los impuestos aplicables en{" "}
          <Link href="/terminos" className="underline hover:text-text">
            los Términos y Condiciones
          </Link>{" "}
          de la plataforma.
        </p>
      </main>
    </div>
  );
}
