/**
 * Página de Contacto — `/contacto`.
 *
 * Muestra datos de contacto: teléfono, correo, dirección fiscal, RUC y redes.
 * Los valores reales se marcan como TODO para que el dueño los complete.
 * Los enlaces de redes usan URLs reales con handle placeholder.
 *
 * Server Component público — no requiere sesión.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { Mail, MapPin, Phone } from "lucide-react";

export const metadata: Metadata = {
  title: "Contacto — Edubba",
  description: "Datos de contacto de Edubba — correo, teléfono y redes sociales.",
};

// ---------------------------------------------------------------------------
// Datos de contacto — TODO: reemplazar con valores reales antes de publicar
// ---------------------------------------------------------------------------

/**
 * Datos de contacto de la empresa.
 * TODO: reemplazar todos los campos marcados con "TODO" con valores reales.
 */
const CONTACT = {
  // TODO: reemplazar con el teléfono real de la empresa (con código de país)
  phone: "TODO",
  // Correo público de soporte del equipo Edubba. Buzón Gmail dedicado (no es la
  // dirección personal). Migrar a soporte@<dominio-propio> cuando se adquiera uno.
  email: "soporte.edubba@gmail.com",
  // TODO: reemplazar con la dirección fiscal completa
  address: "TODO — Lima, Perú",
  // TODO: reemplazar con el RUC real de la empresa
  ruc: "TODO",
  social: {
    // TODO: reemplazar "TODO_edubba" con el handle de Instagram real
    instagram: "https://instagram.com/TODO_edubba",
    // TODO: reemplazar "TODO" con el número de WhatsApp real (formato: 51XXXXXXXXX)
    whatsapp: "https://wa.me/TODO",
    // TODO: reemplazar "TODO_edubba" con el handle de LinkedIn real
    linkedin: "https://www.linkedin.com/company/TODO_edubba",
  },
} as const;

/**
 * Página de contacto.
 *
 * @returns la página `/contacto`
 */
export default function ContactoPage(): JSX.Element {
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
        aria-label="Contacto"
      >
        <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
          Contacto
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-text-muted">
          ¿Tienes preguntas, sugerencias o necesitas soporte? Escríbenos a través de
          cualquiera de los canales a continuación.
        </p>

        <div className="mt-8 space-y-4">

          {/* Correo */}
          <div className="flex items-start gap-4 rounded-2xl border border-border bg-surface px-5 py-4">
            <Mail
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-primary"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Correo electrónico
              </p>
              <a
                href={`mailto:${CONTACT.email}`}
                className="mt-0.5 block text-sm font-medium text-text hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`Enviar correo a ${CONTACT.email}`}
              >
                {CONTACT.email}
              </a>
            </div>
          </div>

          {/* Teléfono */}
          <div className="flex items-start gap-4 rounded-2xl border border-border bg-surface px-5 py-4">
            <Phone
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-primary"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Teléfono / WhatsApp
              </p>
              <a
                href={CONTACT.social.whatsapp}
                rel="noopener noreferrer"
                target="_blank"
                className="mt-0.5 block text-sm font-medium text-text hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`Escribir por WhatsApp al número ${CONTACT.phone}`}
              >
                {CONTACT.phone}
              </a>
            </div>
          </div>

          {/* Dirección y datos fiscales */}
          <div className="flex items-start gap-4 rounded-2xl border border-border bg-surface px-5 py-4">
            <MapPin
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0 text-primary"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Dirección fiscal
              </p>
              <p className="mt-0.5 text-sm font-medium text-text">
                {CONTACT.address}
              </p>
              <p className="mt-1 text-xs text-text-muted">
                RUC: {CONTACT.ruc}
              </p>
            </div>
          </div>

          {/* Redes sociales */}
          <div className="rounded-2xl border border-border bg-surface px-5 py-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Redes sociales
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <a
                href={CONTACT.social.instagram}
                rel="noopener noreferrer"
                target="_blank"
                aria-label="Seguirnos en Instagram"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 text-sm font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {/* Ícono SVG inline de Instagram (sin dependencia adicional) */}
                <svg
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                </svg>
                Instagram
              </a>

              <a
                href={CONTACT.social.whatsapp}
                rel="noopener noreferrer"
                target="_blank"
                aria-label="Contactarnos por WhatsApp"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 text-sm font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {/* Ícono SVG inline de WhatsApp */}
                <svg
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                </svg>
                WhatsApp
              </a>

              <a
                href={CONTACT.social.linkedin}
                rel="noopener noreferrer"
                target="_blank"
                aria-label="Seguirnos en LinkedIn"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 text-sm font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {/* Ícono SVG inline de LinkedIn */}
                <svg
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
                LinkedIn
              </a>
            </div>
          </div>

          {/* Enlace al libro de reclamaciones */}
          <div className="rounded-2xl border border-primary/30 bg-primary/5 px-5 py-4">
            <p className="text-sm font-medium text-text">
              ¿Tienes un reclamo o queja formal?
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Puedes registrarlo en nuestro Libro de Reclamaciones Virtual, conforme
              a lo establecido por el Código de Protección y Defensa del Consumidor.
            </p>
            <Link
              href="/reclamaciones"
              className="mt-3 inline-flex min-h-[44px] items-center rounded-xl border border-primary px-4 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Ir al Libro de Reclamaciones
            </Link>
          </div>

        </div>
      </main>
    </div>
  );
}
