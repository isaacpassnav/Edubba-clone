"use client";

/**
 * DemoBanner — aviso sobrio para cuentas de demostración compartidas.
 *
 * Detecta si el usuario autenticado es una cuenta demo comparando su email
 * contra la lista `DEMO_EMAILS`. Si coincide, muestra un banner discreto
 * recordando las restricciones de uso y ofreciendo crear una cuenta propia.
 *
 * Accesibilidad: usa `role="status"` y `aria-live="polite"` para que los
 * lectores de pantalla anuncien el aviso sin interrumpir al usuario.
 *
 * Posición: se renderiza dentro del `MeProvider` de `AppHeader`, justo debajo
 * de la barra de navegación, en todas las páginas autenticadas.
 */

import Link from "next/link";
import { useMeContext } from "@/components/layout/MeProvider";

/**
 * Emails de cuentas demo compartidas.
 * Debe coincidir con la variable de entorno DEMO_EMAILS del backend.
 */
const DEMO_EMAILS: ReadonlyArray<string> = ["demo@gmail.com", "demopro@gmail.com"];

/**
 * Banner de cuenta demo. No renderiza nada si el perfil no está cargado
 * o el email del usuario no pertenece a las cuentas demo.
 *
 * @returns el banner de demostración o null
 */
export function DemoBanner(): JSX.Element | null {
  const { profile, loading } = useMeContext();

  // Sin perfil cargado o email no en DEMO_EMAILS: no renderizar nada.
  if (loading || !profile?.email || !DEMO_EMAILS.includes(profile.email)) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="px-4 py-2 sm:px-6"
    >
      <div className="rounded-xl border border-border bg-surface px-4 py-2 text-xs text-text-muted">
        Cuenta de demostración compartida: el uso automatizado o indebido se monitorea y puede suspenderse sin previo aviso.{" "}
        {/*
          CTA apunta a /planes (formulario DemoRequestWidget) porque el auto-registro
          está deshabilitado (SIGNUP_ENABLED=false → /registro redirige a /login).
          Cuando SIGNUP_ENABLED se reactive, cambiar href a "/registro" y el texto
          a "Crea tu cuenta".
        */}
        <Link href="/planes" className="text-primary underline hover:text-primary-hover">Solicita tu acceso</Link>{" "}
        para uso real.
      </div>
    </div>
  );
}
