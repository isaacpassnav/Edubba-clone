/**
 * Página de inicio de sesión — `/login`.
 *
 * Server Component que renderiza la tarjeta centrada con el wordmark Edubba y
 * el formulario cliente (`LoginForm`). Diseño "Clinical Minimal": fondo oscuro,
 * tarjeta surface, acento teal. Incluye `<Suspense>` requerido por `useSearchParams`
 * en el componente hijo.
 */

import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthHeader } from "@/components/layout/AuthHeader";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = {
  title: "Iniciar sesión — Edubba",
  description: "Accedé a la referencia farmacológica inteligente de Edubba.",
};

/**
 * Página de login. Renderiza la tarjeta auth centrada con el formulario.
 *
 * @returns la página `/login`
 */
export default function LoginPage(): JSX.Element {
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
          <h1 className="mb-6 font-display text-xl font-semibold text-text">
            Iniciar sesión
          </h1>
          {/*
            Suspense requerido: `LoginForm` usa `useSearchParams()` que activa
            el límite de Suspense en el App Router de Next.js 14.
          */}
          <Suspense
            fallback={
              <div className="flex flex-col gap-5">
                <div className="h-[44px] animate-pulse rounded-xl bg-surface-elevated" />
                <div className="h-[44px] animate-pulse rounded-xl bg-surface-elevated" />
                <div className="h-[44px] animate-pulse rounded-xl bg-surface-elevated" />
              </div>
            }
          >
            <LoginForm />
          </Suspense>
        </div>
        </div>
      </main>
    </div>
  );
}
