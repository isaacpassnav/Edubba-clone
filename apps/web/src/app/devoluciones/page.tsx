/**
 * Política de Cambios y Devoluciones — `/devoluciones`.
 *
 * Aplica a servicios digitales de suscripción. Explica que el trial de 7 días
 * es el período de prueba; tras el cobro no hay reembolso del período en curso,
 * pero se puede cancelar la renovación en cualquier momento.
 *
 * Server Component público — no requiere sesión.
 */

import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Política de Devoluciones — Edubba",
  description:
    "Política de cambios y devoluciones de Edubba para suscripciones de servicio digital.",
};

/** Fecha de última actualización de este documento. */
const LAST_UPDATED = "13 de junio de 2026";

/**
 * Página de Política de Devoluciones.
 *
 * @returns la página `/devoluciones`
 */
export default function DevolucionesPage(): JSX.Element {
  return (
    <div className="flex flex-col">
      {/* Header simple */}
      <header className="sticky top-0 z-20 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link
            href="/"
            className="rounded-lg font-display text-xl font-semibold tracking-tight text-text transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Edubba
          </Link>
        </div>
      </header>

      <main
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6"
        aria-label="Política de Devoluciones"
      >
        <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
          Política de Cambios y Devoluciones
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          Última actualización: {LAST_UPDATED}
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-text-muted">

          {/* 1. Tipo de servicio */}
          <section aria-labelledby="dr-servicio">
            <h2
              id="dr-servicio"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              1. Naturaleza del servicio
            </h2>
            <p>
              Edubba es una plataforma de servicio digital de acceso por suscripción.
              El acceso se habilita de forma inmediata al confirmarse el pago. Por
              tratarse de un bien digital consumido de manera instantánea, aplican
              condiciones específicas respecto a devoluciones.
            </p>
          </section>

          {/* 2. Trial */}
          <section aria-labelledby="dr-trial">
            <h2
              id="dr-trial"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              2. Trial de 7 días — período de prueba
            </h2>
            <p>
              Todos los usuarios nuevos reciben un{" "}
              <span className="font-medium text-text">trial gratuito de 7 días</span>{" "}
              con acceso total a la plataforma. Este período es la oportunidad de
              evaluar el servicio sin ningún cargo.
            </p>
            <p className="mt-3 rounded-xl border border-border bg-surface px-4 py-3 font-medium text-text">
              No se realiza ningún cobro automático al finalizar el trial. El usuario
              elige activamente un plan de pago si desea continuar.
            </p>
          </section>

          {/* 3. Política de no reembolso */}
          <section aria-labelledby="dr-reembolso">
            <h2
              id="dr-reembolso"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              3. Política de no reembolso del período en curso
            </h2>
            <p>
              Una vez realizado el primer cobro de una suscripción (mensual o anual),{" "}
              <span className="font-medium text-text">
                no se emiten reembolsos por el período en curso
              </span>
              . El acceso permanece activo hasta el final del período pagado,
              incluso si el usuario decide cancelar antes.
            </p>
            <p className="mt-3">
              Esta política se aplica porque el acceso al servicio digital se activa
              de forma inmediata al confirmarse el pago.
            </p>
          </section>

          {/* 4. Cancelación y acceso restante */}
          <section aria-labelledby="dr-cancelacion">
            <h2
              id="dr-cancelacion"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              4. Cancelación: acceso hasta el fin del período
            </h2>
            <p>
              Puedes cancelar la renovación automática de tu suscripción en cualquier
              momento desde{" "}
              <span className="font-medium text-text">Configuración → Plan y facturación</span>.
            </p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>La cancelación es inmediata: no se realizará el siguiente cobro.</li>
              <li>
                Conservarás acceso a todas las funciones de tu plan hasta que finalice
                el período ya pagado.
              </li>
              <li>
                Al vencer el período, el acceso se limita al nivel sin suscripción.
              </li>
            </ul>
          </section>

          {/* 5. Casos excepcionales */}
          <section aria-labelledby="dr-excepciones">
            <h2
              id="dr-excepciones"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              5. Casos excepcionales
            </h2>
            <p>
              Evaluamos solicitudes de devolución de manera excepcional en los
              siguientes casos:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>
                Cobros duplicados por error técnico documentado.
              </li>
              <li>
                Falla total del servicio imputable a Edubba durante el período pagado.
              </li>
            </ul>
            <p className="mt-3">
              Para solicitar una devolución excepcional, contáctanos a través de{" "}
              <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                nuestra página de contacto
              </Link>{" "}
              o registra un{" "}
              <Link href="/reclamaciones" className="text-primary underline hover:text-primary-hover">
                reclamo en el Libro de Reclamaciones
              </Link>
              .
            </p>
          </section>

          {/* 6. Proceso */}
          <section aria-labelledby="dr-proceso">
            <h2
              id="dr-proceso"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              6. ¿Cómo solicitar una devolución?
            </h2>
            <ol className="mt-3 list-inside list-decimal space-y-2 pl-2">
              <li>
                Ingresa a{" "}
                <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                  Contacto
                </Link>{" "}
                o{" "}
                <Link href="/reclamaciones" className="text-primary underline hover:text-primary-hover">
                  el Libro de Reclamaciones
                </Link>
                .
              </li>
              <li>
                Indica el motivo de tu solicitud, tu correo de cuenta y el comprobante
                de pago (si lo tienes).
              </li>
              <li>
                Responderemos en un plazo máximo de{" "}
                <span className="font-medium text-text">15 días hábiles</span>.
              </li>
            </ol>
          </section>

          {/* 7. Contacto */}
          <section aria-labelledby="dr-contacto">
            <h2
              id="dr-contacto"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              7. Contacto
            </h2>
            <p>
              Para cualquier consulta sobre esta política, puedes escribirnos a través
              de{" "}
              <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                nuestra página de contacto
              </Link>
              .
            </p>
          </section>

        </div>
      </main>
    </div>
  );
}
