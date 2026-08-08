/**
 * Ruta /vacunas — Índice de Fichas de Vacunas.
 *
 * Server Component: obtiene el token de sesión vía el server client de Supabase
 * y llama a `GET /api/vaccines`. Los ítems se renderizan como tarjetas con enlace
 * a la ficha completa en `/vacunas/[key]`.
 *
 * Gate de acceso: solo sesión activa (sin requisito de plan de pago). El layout
 * ya verifica la sesión y redirige si no existe; esta página lo confirma como
 * defensa en profundidad.
 *
 * Accesibilidad:
 *   - `<main>` con `aria-labelledby` apuntando al h1.
 *   - Lista de tarjetas con `role="list"` y ítems `role="listitem"`.
 *   - Estado vacío con `role="status"`.
 *   - Icono decorativo `aria-hidden`.
 */

import Link from "next/link";
import { Syringe } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listVaccines } from "@/lib/vaccines-api";
import { VacunasModuleTabs } from "@/components/vaccines/VacunasModuleTabs";

/** Metadatos de SEO para la ruta /vacunas. */
export const metadata: Metadata = {
  title: "Fichas de Vacunas | Edubba",
  description:
    "Fichas técnicas de vacunas del Esquema Nacional de Inmunizaciones del Perú. " +
    "Composición, posología, contraindicaciones y conservación.",
};

/**
 * Página de índice del módulo Fichas de Vacunas.
 *
 * Obtiene el token del servidor, carga el listado de vacunas publicadas y
 * renderiza tarjetas de acceso rápido a cada ficha.
 *
 * @returns la página /vacunas con la cuadrícula de tarjetas o estado vacío
 */
export default async function VacunasPage(): Promise<JSX.Element> {
  // Obtener token del server client (el layout ya verificó la sesión;
  // se repite aquí como defensa en profundidad — fail-closed).
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // Precargar el listado de vacunas con el token de sesión.
  const vaccines = await listVaccines(session.access_token);

  return (
    <main
      className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6"
      aria-labelledby="vacunas-heading"
    >
      {/* Encabezado de la sección */}
      <div className="flex items-center gap-3">
        <Syringe
          aria-hidden={true}
          className="h-7 w-7 text-primary"
        />
        <h1
          id="vacunas-heading"
          className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl"
        >
          Fichas de Vacunas
        </h1>
      </div>

      <p className="mt-2 text-sm text-text-muted">
        Fichas técnicas de los biológicos del Esquema Nacional de Inmunizaciones.
        Referencia para enfermeros y profesionales de la salud.
      </p>

      {/* Control de tabs Calendario | Fichas (componente cliente) */}
      <VacunasModuleTabs />

      {/* Listado de vacunas o estado vacío */}
      {vaccines.length === 0 ? (
        <div
          role="status"
          aria-label="No hay fichas de vacunas disponibles en este momento"
          className="mt-10 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center"
        >
          <Syringe aria-hidden={true} className="h-8 w-8 text-text-muted opacity-50" />
          <p className="font-display text-base font-semibold text-text">
            Sin fichas disponibles
          </p>
          <p className="max-w-sm text-sm text-text-muted">
            No se pudieron cargar las fichas de vacunas. Verifica tu conexión
            o inténtalo nuevamente más tarde.
          </p>
        </div>
      ) : (
        // Grid con filas de altura uniforme: items-stretch + h-full en tarjeta
        // garantizan que todas las cards midan igual sin importar el largo del nombre.
        <ul
          role="list"
          aria-label="Listado de fichas de vacunas"
          className="mt-8 grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {vaccines.map((vaccine) => (
            <li key={vaccine.vaccine_key} role="listitem" className="h-full">
              <Link
                href={`/vacunas/${vaccine.vaccine_key}`}
                aria-label={`Ver ficha de ${vaccine.name}`}
                className={[
                  "flex h-full flex-col gap-1.5 rounded-xl border border-border bg-surface p-4",
                  "transition-colors hover:border-primary/50 hover:bg-surface-elevated",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  "focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                ].join(" ")}
              >
                {/* Nombre completo */}
                <span className="font-semibold leading-snug text-text">
                  {vaccine.name}
                </span>

                {/* Nombre corto como chip si existe — se ancla al fondo con mt-auto */}
                {vaccine.short_name !== null && (
                  <span className="mt-auto inline-flex w-fit items-center rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                    {vaccine.short_name}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* Disclaimer legal */}
      <footer
        role="contentinfo"
        aria-label="Fuente normativa y aviso legal de las fichas de vacunas"
        className="mt-10 border-t border-border pt-4 text-xs text-text-muted"
      >
        <p>
          <strong>Fuente:</strong> Manual de Inmunizaciones MINSA y NTS N°
          246-MINSA/DGIESP-2026. Referencia oficial; no reemplaza el criterio
          clínico ni la versión vigente de la norma.
        </p>
      </footer>
    </main>
  );
}
