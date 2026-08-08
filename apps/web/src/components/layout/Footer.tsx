/**
 * Footer — pie de página global de Edubba (design system "Clinical Minimal").
 *
 * Layout compacto de 3 columnas + línea inferior:
 *   Izquierda: marca Edubba + subtítulo.
 *   Centro: enlaces de navegación legales (Planes, Términos, Privacidad,
 *           Contacto, Devoluciones) + Libro de Reclamaciones destacado.
 *   Derecha: fuentes de datos (RxNorm, OpenFDA, WHO/OMS) con links oficiales.
 *
 * Línea inferior: Versión · Build · © año Edubba.
 *
 * Libro de Reclamaciones va destacado (obligación INDECOPI — Ley 29571).
 * Compatible con tema claro y oscuro (usa tokens semánticos).
 *
 * @returns el `<footer>` compacto de 3 columnas
 */

import Link from "next/link";
import { ScrollText } from "lucide-react";

/** Versión sincronizada con apps/web/package.json. */
const APP_VERSION = "0.1.0";

/** Año de copyright (actualizar en cada release anual). */
const COPYRIGHT_YEAR = 2026;

/** Clase base para los enlaces del footer. */
const linkClass =
  "text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary";

/**
 * Pie de página global compacto de Edubba.
 *
 * @returns el footer en 3 columnas con línea inferior
 */
export function Footer(): JSX.Element {
  return (
    <footer
      aria-label="Pie de página"
      className="border-t border-border bg-background px-4 py-10 text-sm text-text-muted sm:px-6 lg:px-8 print:hidden"
    >
      <div className="mx-auto w-full max-w-7xl">
        {/* Fila principal: 3 columnas en desktop, apiladas en móvil */}
        <div className="grid gap-10 sm:grid-cols-3 sm:gap-12">
          {/* ---- Columna izquierda: marca + Libro de Reclamaciones ---- */}
          <div className="space-y-1">
            <p className="font-display text-base font-semibold tracking-tight text-text">
              Edubba
            </p>
            <p className="text-xs text-text-muted">Medical Intelligence Platform</p>
            <p className="mt-2 text-xs text-text-muted">
              Herramienta de referencia educativa.{" "}
              <span className="font-medium text-text">
                No reemplaza el criterio clínico.
              </span>
            </p>

            {/* Libro de Reclamaciones — debajo de la descripción (obligatorio INDECOPI, Ley 29571) */}
            <Link
              href="/reclamaciones"
              aria-label="Libro de Reclamaciones Virtual — INDECOPI"
              className="mt-4 inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ScrollText aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-primary" />
              Libro de Reclamaciones
            </Link>
          </div>

          {/* ---- Columna central: enlaces legales ---- */}
          <nav
            aria-label="Páginas legales e informativas"
            className="flex flex-col gap-2.5"
          >
            <Link href="/planes" className={linkClass}>
              Planes
            </Link>
            <Link href="/terminos" className={linkClass}>
              Términos
            </Link>
            <Link href="/privacidad" className={linkClass}>
              Privacidad
            </Link>
            <Link href="/devoluciones" className={linkClass}>
              Devoluciones
            </Link>
            <Link href="/contacto" className={linkClass}>
              Contacto
            </Link>
          </nav>

          {/* ---- Columna derecha: fuentes de datos ---- */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Fuentes de datos
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5">
              <a
                href="https://www.nlm.nih.gov/research/umls/rxnorm/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="RxNorm — NIH (abre en nueva pestaña)"
                className={linkClass}
              >
                RxNorm
              </a>
              <a
                href="https://open.fda.gov/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="OpenFDA — FDA (abre en nueva pestaña)"
                className={linkClass}
              >
                OpenFDA
              </a>
              <a
                href="https://www.who.int/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="OMS / WHO — Organización Mundial de la Salud (abre en nueva pestaña)"
                className={linkClass}
              >
                WHO/OMS
              </a>
            </div>
          </div>
        </div>

        {/* Línea inferior: versión, build y copyright */}
        <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-6 text-xs text-text-muted">
          <span>
            Versión {APP_VERSION} · Build Fase 1
          </span>
          <span>
            © {COPYRIGHT_YEAR} Edubba — Medical Intelligence Platform
          </span>
        </div>
      </div>
    </footer>
  );
}
