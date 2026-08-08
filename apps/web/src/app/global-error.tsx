"use client";

import * as Sentry from "@sentry/nextjs";
import NextError from "next/error";
import { useEffect } from "react";

/**
 * Boundary de error global del App Router.
 *
 * Se activa cuando un error no capturado sube hasta el layout raíz.
 * Registra la excepción en Sentry (PII-safe: solo el error, sin datos de pacientes)
 * y renderiza la página de error estándar de Next.js.
 *
 * Notas de seguridad:
 * - Solo `Sentry.captureException(error)` — no se envía contexto adicional.
 * - `sendDefaultPii` está desactivado en la init del cliente (instrumentation-client.ts),
 *   por lo que cookies, IP y headers NO se adjuntan al evento.
 * - Nunca mostrar detalles del error al usuario final (datos médicos en stack traces).
 *
 * @param error  Error no capturado con digest opcional de Next.js.
 * @see https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/#react-render-errors-in-app-router
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}): JSX.Element {
  useEffect(() => {
    // Envía el error a Sentry respetando la configuración PII-safe.
    Sentry.captureException(error);
  }, [error]);

  return (
    // global-error reemplaza el layout raíz, por lo que debe incluir <html> y <body>.
    <html lang="es" className="dark">
      <body className="flex min-h-dvh flex-col items-center justify-center bg-[#0B1220] font-sans text-white antialiased">
        {/*
         * NextError con statusCode=0: el App Router no expone códigos HTTP para
         * errores de render, por lo que se usa 0 como convención de Sentry.
         * El componente muestra un mensaje de error genérico y amigable.
         */}
        <NextError statusCode={0} />
      </body>
    </html>
  );
}
