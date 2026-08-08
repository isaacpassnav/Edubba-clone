/**
 * Política de Privacidad — `/privacidad`.
 *
 * Cumple con la Ley N° 29733 (Ley de Protección de Datos Personales del Perú).
 * Describe: datos recogidos, finalidad, conservación, derechos ARCO y contacto.
 *
 * Server Component público — no requiere sesión.
 */

import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Política de Privacidad — Edubba",
  description:
    "Política de privacidad de Edubba conforme a la Ley N° 29733 de Protección de Datos Personales del Perú.",
};

/** Fecha de última actualización de este documento. */
const LAST_UPDATED = "13 de junio de 2026";

/**
 * Página de Política de Privacidad.
 *
 * @returns la página `/privacidad`
 */
export default function PrivacidadPage(): JSX.Element {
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
        aria-label="Política de Privacidad"
      >
        <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
          Política de Privacidad
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          Última actualización: {LAST_UPDATED} · Conforme a la Ley N° 29733 — Ley de
          Protección de Datos Personales del Perú
        </p>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-text-muted">

          {/* 1. Responsable */}
          <section aria-labelledby="pp-responsable">
            <h2
              id="pp-responsable"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              1. Responsable del tratamiento
            </h2>
            <p>
              El responsable del tratamiento de tus datos personales es el titular de
              la plataforma Edubba, con los datos de contacto indicados en{" "}
              <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                nuestra página de contacto
              </Link>
              .
              {/* TODO: completar con nombre completo, RUC y domicilio fiscal del titular */}
            </p>
          </section>

          {/* 2. Datos recogidos */}
          <section aria-labelledby="pp-datos">
            <h2
              id="pp-datos"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              2. Datos personales que recogemos
            </h2>
            <p>
              Al registrarte y usar Edubba podemos recoger los siguientes datos:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-2 pl-2">
              <li>
                <span className="font-medium text-text">Datos de cuenta:</span>{" "}
                correo electrónico, nombre completo y tipo de profesión/rol.
              </li>
              <li>
                <span className="font-medium text-text">Datos de uso:</span> búsquedas
                realizadas (anonimizadas), funcionalidades utilizadas, país de acceso.
              </li>
              <li>
                <span className="font-medium text-text">Datos de sesión:</span>{" "}
                dirección IP, navegador y sistema operativo (logs de seguridad).
              </li>
            </ul>
            <div className="mt-4 rounded-xl border border-border bg-surface px-4 py-3">
              <p className="font-medium text-text">
                Datos de pago — procesados íntegramente por la pasarela
              </p>
              <p className="mt-1">
                Los datos de tarjeta (número, CVV, fecha de vencimiento) son
                procesados íntegramente por la pasarela de pago{" "}
                <span className="font-medium text-text">Culqi</span>.
                Dichos datos <strong className="text-text">nunca llegan ni se almacenan</strong>{" "}
                en los servidores de Edubba. Solo conservamos el identificador de
                suscripción generado por Culqi y el estado del plan.
              </p>
            </div>
          </section>

          {/* 3. Finalidad */}
          <section aria-labelledby="pp-finalidad">
            <h2
              id="pp-finalidad"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              3. Finalidad del tratamiento
            </h2>
            <p>Tratamos tus datos para:</p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>Gestionar tu cuenta y acceso a la plataforma.</li>
              <li>Procesar y gestionar tu suscripción y facturación.</li>
              <li>Enviarte notificaciones relacionadas con tu cuenta (renovaciones, cambios de plan).</li>
              <li>Mejorar la plataforma mediante análisis de uso agregado y anonimizado.</li>
              <li>Cumplir con obligaciones legales y regulatorias aplicables.</li>
            </ul>
            <p className="mt-3">
              No cedemos tus datos a terceros con fines comerciales. Solo los
              compartimos con proveedores de servicio necesarios para el funcionamiento
              de la plataforma (infraestructura, pasarela de pago, autenticación), bajo
              acuerdos de confidencialidad.
            </p>
          </section>

          {/* 4. Base legal */}
          <section aria-labelledby="pp-base-legal">
            <h2
              id="pp-base-legal"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              4. Base legal del tratamiento
            </h2>
            <p>
              El tratamiento de tus datos se realiza sobre la base de:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>
                Tu <span className="font-medium text-text">consentimiento</span> al
                registrarte y aceptar esta política.
              </li>
              <li>
                La <span className="font-medium text-text">ejecución del contrato</span>{" "}
                de suscripción (Términos y Condiciones).
              </li>
              <li>
                El <span className="font-medium text-text">cumplimiento de obligaciones
                legales</span> aplicables en el Perú.
              </li>
            </ul>
          </section>

          {/* 5. Conservación */}
          <section aria-labelledby="pp-conservacion">
            <h2
              id="pp-conservacion"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              5. Conservación de datos
            </h2>
            <p>
              Conservamos tus datos de cuenta mientras tu cuenta permanezca activa.
              Si eliminas tu cuenta, tus datos personales se suprimirán en un plazo
              máximo de 30 días hábiles, salvo que exista obligación legal de
              conservarlos por mayor tiempo.
            </p>
            <p className="mt-3">
              Los registros de seguridad (logs de acceso) se conservan por un período
              mínimo de 6 meses conforme a buenas prácticas de seguridad.
            </p>
          </section>

          {/* 6. Derechos ARCO */}
          <section aria-labelledby="pp-arco">
            <h2
              id="pp-arco"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              6. Derechos ARCO
            </h2>
            <p>
              Conforme a la Ley N° 29733 y su Reglamento, tienes los siguientes
              derechos sobre tus datos personales:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-2 pl-2">
              <li>
                <span className="font-medium text-text">Acceso:</span> conocer qué datos
                tuyos tratamos y cómo los utilizamos.
              </li>
              <li>
                <span className="font-medium text-text">Rectificación:</span> corregir
                datos inexactos o incompletos.
              </li>
              <li>
                <span className="font-medium text-text">Cancelación (supresión):</span>{" "}
                solicitar la eliminación de tus datos cuando ya no sean necesarios.
              </li>
              <li>
                <span className="font-medium text-text">Oposición:</span> oponerte al
                tratamiento de tus datos en determinadas circunstancias.
              </li>
            </ul>
            <p className="mt-3">
              Para ejercer cualquiera de estos derechos, contáctanos a través de{" "}
              <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                nuestra página de contacto
              </Link>
              . Responderemos en un plazo máximo de 20 días hábiles.
            </p>
          </section>

          {/* 7. Cookies */}
          <section aria-labelledby="pp-cookies">
            <h2
              id="pp-cookies"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              7. Cookies y almacenamiento local
            </h2>
            <p>
              Edubba utiliza cookies de sesión de autenticación (necesarias para el
              funcionamiento) y almacenamiento local (IndexedDB/localStorage) para el
              funcionamiento offline (PWA). No utilizamos cookies de seguimiento de
              terceros para publicidad.
            </p>
          </section>

          {/* 8. Seguridad */}
          <section aria-labelledby="pp-seguridad">
            <h2
              id="pp-seguridad"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              8. Seguridad
            </h2>
            <p>
              Aplicamos medidas técnicas y organizativas para proteger tus datos:
              cifrado en tránsito (TLS/HTTPS), cifrado en reposo, control de acceso
              y monitoreo de seguridad. Sin embargo, ningún sistema es 100% seguro;
              en caso de brecha de seguridad que afecte tus datos, te notificaremos
              conforme a la normativa aplicable.
            </p>
          </section>

          {/* 9. Cambios */}
          <section aria-labelledby="pp-cambios">
            <h2
              id="pp-cambios"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              9. Cambios en esta política
            </h2>
            <p>
              Podemos actualizar esta política en cualquier momento. La versión vigente
              se publicará siempre en esta página con la fecha de actualización.
              Si los cambios son sustanciales, te notificaremos por correo electrónico.
            </p>
          </section>

          {/* 10. Contacto */}
          <section aria-labelledby="pp-contacto">
            <h2
              id="pp-contacto"
              className="mb-3 font-display text-lg font-semibold text-text"
            >
              10. Contacto para asuntos de privacidad
            </h2>
            <p>
              Para consultas o ejercicio de derechos ARCO, puedes contactarnos en:
            </p>
            <ul className="mt-3 list-inside list-disc space-y-1 pl-2">
              <li>
                Formulario de contacto:{" "}
                <Link href="/contacto" className="text-primary underline hover:text-primary-hover">
                  Contacto
                </Link>
              </li>
              <li>
                Libro de Reclamaciones Virtual:{" "}
                <Link href="/reclamaciones" className="text-primary underline hover:text-primary-hover">
                  el Libro de Reclamaciones
                </Link>
              </li>
            </ul>
          </section>

        </div>
      </main>
    </div>
  );
}
