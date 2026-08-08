/**
 * Ruta /vacunas/[key] — Ficha completa de una vacuna.
 *
 * Server Component: obtiene el token de sesión vía el server client de Supabase
 * y llama a `GET /api/vaccines/:vaccineKey`. Si la respuesta es null (vacuna
 * inexistente o no publicada) invoca `notFound()` para el 404 de Next.js.
 *
 * DISEÑO: replica la ficha de medicamentos (`/medicamento/[id]`): contenedor
 * `max-w-4xl`, header con el nombre prominente, y secciones como tarjetas de
 * monografía (`MonographSection`) siempre visibles.
 *
 * BOTÓN "VOLVER" CONTEXTUAL (`?from=`): si el usuario llega desde el Calendario
 * de Vacunación (`?from=calendario`), "Volver" lo regresa al calendario en lugar
 * de al listado de vacunas — agiliza la navegación entre calendario y ficha.
 *
 * Gate de acceso: solo sesión activa (el layout ya lo verifica; aquí como defensa
 * en profundidad).
 */

import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarDays } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getVaccineFicha } from "@/lib/vaccines-api";
import { getScheduleByVaccine } from "@/lib/vaccination-api";
import { VaccineFichaView } from "@/components/vaccines/VaccineFichaView";
import { VaccineScheduleTable } from "@/components/vaccines/VaccineScheduleTable";
import { MonographSection } from "@/components/drug/MonographSection";

/** Props de la página de detalle de vacuna. */
interface VacunaDetailPageProps {
  params: { key: string };
  /** Query params; `from` indica el origen para el botón "Volver" contextual. */
  searchParams: { from?: string };
}

/**
 * Destinos del botón "Volver" según el origen (`?from=`). Cualquier valor no
 * listado cae al default (el listado de fichas de vacunas).
 */
const BACK_DEFAULT = { href: "/vacunas", label: "Volver a Vacunas" } as const;
const BACK_TARGETS: Record<string, { href: string; label: string }> = {
  calendario: {
    href: "/vacunacion",
    label: "Volver al calendario de vacunación",
  },
};

/**
 * Genera los metadatos de SEO de forma dinámica según la vacuna solicitada.
 *
 * @param props parámetros de la ruta (key = vaccine_key)
 * @returns metadatos con la clave de la vacuna en el título
 */
export async function generateMetadata({
  params,
}: VacunaDetailPageProps): Promise<Metadata> {
  return {
    title: `Ficha de vacuna: ${params.key} | Edubba`,
    description:
      "Ficha técnica de la vacuna: tipo, composición, esquema, conservación, jeringas, efectos post-vacunales y contraindicaciones.",
  };
}

/**
 * Página de detalle de la ficha de una vacuna.
 *
 * @param props parámetros de la ruta (`key` = vaccine_key) y `searchParams.from`
 * @returns la ficha completa renderizada o el 404 de Next.js
 */
export default async function VacunaDetailPage({
  params,
  searchParams,
}: VacunaDetailPageProps): Promise<JSX.Element> {
  // Botón "Volver" contextual según el origen (?from=); default al listado.
  const back = BACK_TARGETS[searchParams.from ?? ""] ?? BACK_DEFAULT;

  // Verificar sesión (defensa en profundidad — el layout ya lo hizo).
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // Cargar la ficha completa con el token de sesión.
  const ficha = await getVaccineFicha(params.key, session.access_token);

  // Si el backend devolvió null (404 o error) → página 404 de Next.js.
  if (ficha === null) {
    notFound();
  }

  // Cargar las entradas del calendario PAI para esta vacuna.
  // Degrada a [] si el endpoint falla (no interrumpe el render de la ficha).
  const scheduleEntries = await getScheduleByVaccine(
    session.access_token,
    params.key,
  );

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      {/* Volver al origen (calendario o listado, según ?from=) */}
      <Link
        href={back.href}
        className="inline-flex items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:text-text focus-visible:outline-none"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {back.label}
      </Link>

      {/* --- Encabezado (mismo estilo que la ficha de medicamento) --- */}
      <header className="mt-6 space-y-3">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
            {ficha.name}
          </h1>
          <p className="text-text-muted">
            Vacuna{ficha.short_name !== null ? ` · ${ficha.short_name}` : ""}
          </p>
        </div>

        <p className="text-sm text-text-muted">
          <span className="font-medium text-text">Fuente:</span>{" "}
          {ficha.manual_ref}
        </p>

        {/* Acceso directo al calendario PAI para esta vacuna */}
        <Link
          href={`/vacunacion?vaccine=${encodeURIComponent(params.key)}`}
          aria-label={`Ver ${ficha.name} en el calendario de vacunación PAI`}
          className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <CalendarDays aria-hidden={true} className="h-4 w-4 shrink-0" />
          Ver en el calendario
        </Link>
      </header>

      {/* --- Calendario de vacunación por edad (primera tarjeta si hay entradas) --- */}
      {scheduleEntries.length > 0 && (
        <div className="mt-8">
          <MonographSection title="Calendario de vacunación (por edad)">
            <VaccineScheduleTable entries={scheduleEntries} />
          </MonographSection>
        </div>
      )}

      {/* --- Secciones de la ficha (tarjetas de monografía) --- */}
      <VaccineFichaView sections={ficha.sections} />

      {/* Disclaimer legal */}
      <footer
        role="contentinfo"
        aria-label="Aviso legal de la ficha de vacuna"
        className="mt-10 border-t border-border pt-4 text-xs text-text-muted"
      >
        <p>
          Referencia oficial basada en {ficha.manual_ref}. No reemplaza el
          criterio clínico ni la versión vigente de la norma.
        </p>
      </footer>
    </div>
  );
}
