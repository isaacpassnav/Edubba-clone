/**
 * Página de registro — `/registro`.
 *
 * Server Component que renderiza la tarjeta centrada con el wordmark Edubba y
 * el formulario cliente (`RegisterForm`). Diseño "Clinical Minimal" consistente
 * con la página de login.
 */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthHeader } from "@/components/layout/AuthHeader";
import { RegisterForm } from "./RegisterForm";
import { SIGNUP_ENABLED } from "@/lib/featureFlags";

export const metadata: Metadata = {
  title: "Probá Edubba 7 días gratis — Edubba",
  description: "Acceso total durante 7 días. Verificás tu correo y entrás — sin tarjeta requerida.",
};

/**
 * Página de registro de nuevos usuarios.
 *
 * @returns la página `/registro`
 */
export default function RegisterPage(): JSX.Element {
  // Beta cerrada: sin auto-registro público. El alta la hace el equipo en Supabase.
  if (!SIGNUP_ENABLED) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AuthHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-sm">
        {/* Wordmark */}
        <div className="mb-8 text-center">
          <span className="font-display text-3xl font-semibold tracking-tight text-text">
            Edubba
          </span>
          <p className="mt-1 text-sm text-text-muted">
            Referencia farmacológica inteligente
          </p>
        </div>

        {/* Tarjeta */}
        <div className="rounded-2xl border border-border bg-surface p-6 shadow-lg sm:p-8">
          <h1 className="mb-1 font-display text-xl font-semibold text-text">
            Probá Edubba 7 días gratis
          </h1>
          <p className="mb-6 text-sm text-text-muted">
            Acceso total durante 7 días. Sin tarjeta — verificás tu correo y entrás.
          </p>
          <RegisterForm />
        </div>
        </div>
      </main>
    </div>
  );
}
