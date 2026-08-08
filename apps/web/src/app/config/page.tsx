/**
 * Página de configuración / perfil — `/config`.
 *
 * Layout tipo dashboard SaaS premium (estilo Stripe/Linear/Vercel) con el
 * design system "Clinical Minimal": fondo navy, acento teal, fuentes Lexend/Inter.
 *
 * Estructura (max-w-7xl):
 *   Fila 1: Perfil (izq) | Suscripción (der)
 *   Fila 2: Preferencias (full width) — Apariencia, Idioma, Región, Notificaciones
 *   Fila 3: Seguridad (full width) — Cambiar contraseña, Sesiones, Recomendaciones
 *
 * Server Component: lee la sesión de Supabase, obtiene el perfil del usuario
 * desde `GET /api/me`. Ruta protegida por el middleware.
 */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GraduationCap, UserRound } from "lucide-react";
import type { MeResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";
import { getInitials } from "@/lib/initials";
import { AppHeader } from "@/components/layout/AppHeader";
import { TrialBanner } from "@/components/layout/TrialBanner";
import { SignOutButton } from "./SignOutButton";
import { UpgradePlans } from "./UpgradePlans";
import { ConfigPreferences } from "./ConfigPreferences";
import { ConfigSecurity } from "./ConfigSecurity";
import { ConfigProfile } from "./ConfigProfile";

export const metadata: Metadata = {
  title: "Configuración — Edubba",
  description: "Tu perfil, plan y uso en Edubba.",
};

/** Email de la cuenta demo (edición deshabilitada). */
const DEMO_EMAIL = "demo@gmail.com";

/** Etiquetas legibles de profesión. */
const PROFESSION_LABELS: Record<string, string> = {
  nurse: "Enfermero/a",
  physician: "Médico/a",
  pharmacist: "Farmacéutico/a",
  other: "Otro",
};

/**
 * Devuelve la etiqueta de rol/profesión legible para mostrar.
 *
 * @param me perfil del usuario
 * @returns etiqueta en español
 */
function roleLabel(me: MeResponse): string {
  if (me.role === "professional") {
    return me.profession ? (PROFESSION_LABELS[me.profession] ?? "Profesional") : "Profesional";
  }
  if (me.role === "student") {
    return "Estudiante";
  }
  if (me.role === "admin") {
    return "Administrador";
  }
  return "Usuario";
}

/**
 * Página de configuración del usuario — layout premium SaaS.
 *
 * @returns la página `/config`
 */
export default async function ConfigPage(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    redirect("/login");
  }

  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  let me: MeResponse | null = null;
  try {
    const res = await fetch(`${apiBase}/api/me`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (res.ok) {
      me = (await res.json()) as MeResponse;
    }
  } catch {
    me = null;
  }

  // El médico revisor (no super admin) es staff de revisión: no gestiona cuenta/plan.
  // Se le bloquea /config por URL y se le envía a su panel de trabajo.
  if (me?.is_reviewer && !me.is_admin) {
    redirect("/admin");
  }

  const userMeta = session.user.user_metadata as
    | { full_name?: string }
    | undefined;
  const email = me?.email ?? session.user.email ?? "";
  const fullName = me?.full_name ?? userMeta?.full_name ?? null;
  const displayName = fullName ?? email;
  const initials = getInitials(fullName, email);

  const plan = me?.plan ?? "trial";
  const planLabelMap: Record<string, string> = {
    profesional: "Profesional",
    ilimitado: "Ilimitado",
    estudiante: "Estudiante",
    trial: "Prueba",
  };
  const planLabel = planLabelMap[plan] ?? "Prueba";

  const isDemo = email.toLowerCase() === DEMO_EMAIL;
  const isTrial = me?.is_trial ?? false;
  const trialEndsAt = me?.trial_ends_at ?? null;

  // Etiqueta de rol visible en la card de perfil.
  const professionLabel = me ? roleLabel(me) : "Usuario";
  const universityLabel =
    me?.role === "student" && me.university ? ` · ${me.university}` : "";

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      {/* Banner de trial activo */}
      {isTrial && <TrialBanner trialEndsAt={trialEndsAt} />}

      <main
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8"
        aria-label="Configuración de cuenta"
      >
        {/* Encabezado de página */}
        <div className="mb-10">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
            Configuración
          </h1>
          <p className="mt-1 text-sm text-text-muted">
            Administra tu cuenta, preferencias y configuración de la aplicación.
          </p>
        </div>

        {me === null && (
          <p
            role="alert"
            className="mb-6 rounded-xl border border-severity-mild/40 bg-severity-mild/10 px-4 py-3 text-sm text-text"
          >
            No se pudo cargar tu perfil completo. Mostrando los datos básicos de tu sesión.
          </p>
        )}

        {/* ----------------------------------------------------------------
            FILA 1 — Perfil | Suscripción (2 columnas en desktop)
        ---------------------------------------------------------------- */}
        <div className="grid gap-8 lg:grid-cols-2">
          {/* Card: Perfil */}
          <section
            aria-labelledby="section-profile-heading"
            className="rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8"
          >
            <h2
              id="section-profile-heading"
              className="mb-5 font-display text-sm font-semibold uppercase tracking-wider text-text-muted"
            >
              Perfil
            </h2>

            {/* Avatar + datos */}
            <div className="flex items-center gap-4">
              <span
                aria-hidden="true"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/15 font-display text-lg font-semibold text-primary"
              >
                {initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-base font-semibold text-text">
                  {displayName}
                </p>
                {me && (
                  <p className="flex items-center gap-1.5 text-sm text-text-muted">
                    {me.role === "student" ? (
                      <GraduationCap aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <UserRound aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {professionLabel}
                      {universityLabel}
                    </span>
                  </p>
                )}
                <p className="mt-0.5 truncate text-xs text-text-muted">{email}</p>
              </div>
            </div>

            {/* Uso diario — visible cuando hay límite activo */}
            {me && me.usage.limit !== null && (
              <div className="mt-5 rounded-xl border border-border bg-surface-elevated px-4 py-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-medium text-text-muted">Uso de hoy</span>
                  <span className="text-xs text-text-muted">
                    <span className="font-semibold text-text">{me.usage.used}</span>
                    {" / "}
                    {me.usage.limit} búsquedas
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border"
                  role="progressbar"
                  aria-valuenow={me.usage.used}
                  aria-valuemin={0}
                  aria-valuemax={me.usage.limit}
                  aria-label="Búsquedas usadas hoy"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((me.usage.used / me.usage.limit) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Editar perfil — formulario colapsable de AccountSettings */}
            <div className="mt-5 border-t border-border pt-5">
              <ConfigProfile
                initialFullName={fullName ?? ""}
                initialEmail={email}
                isDemo={isDemo}
              />
            </div>

            {/* Cerrar sesión */}
            <div className="mt-4">
              <SignOutButton />
            </div>
          </section>

          {/* Card: Suscripción */}
          <section
            aria-labelledby="section-subscription-heading"
            className="rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8"
          >
            <h2
              id="section-subscription-heading"
              className="mb-5 font-display text-sm font-semibold uppercase tracking-wider text-text-muted"
            >
              Suscripción
            </h2>

            {/* Plan actual */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-text-muted">Plan actual</p>
                <p className="font-display text-lg font-semibold text-text">{planLabel}</p>
              </div>
              <span
                className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold ${
                  plan === "profesional" || plan === "ilimitado"
                    ? "bg-primary/15 text-primary"
                    : "bg-surface-elevated text-text-muted"
                }`}
              >
                {planLabel}
              </span>
            </div>

            {/* Separador */}
            <div className="my-5 border-t border-border" />

            {/* Componente de upgrade — NO tocar la lógica de checkout de Culqi */}
            <UpgradePlans plan={plan} trialEndsAt={trialEndsAt} />
          </section>
        </div>

        {/* ----------------------------------------------------------------
            FILA 2 — Preferencias (full width)
        ---------------------------------------------------------------- */}
        <section
          aria-labelledby="section-preferences-heading"
          className="mt-8 rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8"
        >
          <h2
            id="section-preferences-heading"
            className="mb-5 font-display text-sm font-semibold uppercase tracking-wider text-text-muted"
          >
            Preferencias
          </h2>

          {/* Grid horizontal de preferencias */}
          <ConfigPreferences />
        </section>

        {/* ----------------------------------------------------------------
            FILA 3 — Seguridad (full width, 3 columnas)
        ---------------------------------------------------------------- */}
        <section
          aria-labelledby="section-security-heading"
          className="mt-8 rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-8"
        >
          <h2
            id="section-security-heading"
            className="mb-5 font-display text-sm font-semibold uppercase tracking-wider text-text-muted"
          >
            Seguridad
          </h2>

          <ConfigSecurity
            initialEmail={email}
            isDemo={isDemo}
          />
        </section>
      </main>
    </div>
  );
}
