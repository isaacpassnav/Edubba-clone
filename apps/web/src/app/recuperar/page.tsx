/**
 * Página de recuperación de contraseña — `/recuperar`.
 *
 * Server Component que renderiza la tarjeta centrada con el wordmark Edubba y
 * el formulario cliente (`RecoverForm`). Diseño "Clinical Minimal" consistente
 * con `/login` y `/registro`: AuthHeader + card centrada.
 *
 * El formulario maneja dos modos:
 *   - "solicitar": el usuario ingresa su email para recibir el enlace de reset.
 *   - "restablecer": el usuario llega desde el enlace del correo y establece
 *     una nueva contraseña (detectado via onAuthStateChange PASSWORD_RECOVERY).
 */

import type { Metadata } from "next";
import { AuthHeader } from "@/components/layout/AuthHeader";
import { RecoverForm } from "./RecoverForm";

export const metadata: Metadata = {
  title: "Recuperar contraseña — Edubba",
  description: "Restablecé tu contraseña de Edubba.",
};

/**
 * Página de recuperación de contraseña.
 *
 * @returns la página `/recuperar`
 */
export default function RecoverPage(): JSX.Element {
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
            <RecoverForm />
          </div>
        </div>
      </main>
    </div>
  );
}
