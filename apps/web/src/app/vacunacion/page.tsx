/**
 * Ruta /vacunacion — Calendario de Vacunación PAI Perú.
 *
 * Server Component: obtiene el token de sesión vía el server client de Supabase
 * y llama a `GET /api/vaccination-schedule`. Los datos se pasan al componente
 * cliente `VaccinationScheduleView` para el render interactivo del acordeón.
 *
 * Gate de acceso: solo sesión activa (sin requisito de plan de pago). El layout
 * ya verifica la sesión y redirige si no existe; esta página lo confirma como
 * defensa en profundidad.
 *
 * Accesibilidad:
 *   - `<main>` con `aria-labelledby` apuntando al h1.
 *   - Icono decorativo `aria-hidden`.
 *   - Disclaimer legal al pie con `role="contentinfo"` y `aria-label`.
 *
 * Fuente normativa: NTS N° 246-MINSA/DGIESP-2026 (Esquema Nacional de
 * Inmunizaciones). Segmento core: Enfermeros. También disponible para
 * Farmacéuticos y Estudiantes.
 */

import { redirect } from "next/navigation";
import { Syringe } from "lucide-react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getVaccinationSchedule } from "@/lib/vaccination-api";
import { listVaccines } from "@/lib/vaccines-api";
import { VaccinationScheduleView } from "@/components/vaccination/VaccinationScheduleView";
import { VacunasModuleTabs } from "@/components/vaccines/VacunasModuleTabs";

/** Props de la página del calendario de vacunación. */
interface VacunacionPageProps {
  /**
   * Query params. `vaccine` es el `vaccine_key` del biológico que debe
   * recibir el foco al cargar (deep-link desde la ficha de vacuna o desde
   * la ficha de fármaco). Ausente cuando se accede al calendario directamente.
   */
  searchParams: { vaccine?: string };
}

/** Metadatos de SEO para la ruta /vacunacion. */
export const metadata: Metadata = {
  title: "Calendario de Vacunación | Edubba",
  description:
    "Esquema Nacional de Inmunizaciones del Perú (NTS N° 246-MINSA/DGIESP-2026). " +
    "Referencia para enfermeros, farmacéuticos y profesionales de la salud.",
};

/**
 * Página del Calendario de Vacunación PAI Perú.
 *
 * Obtiene el token del servidor, precarga el calendario completo y delega
 * el render interactivo (acordeón) al componente cliente.
 *
 * @returns la página /vacunacion con el acordeón por ciclo de vida
 */
export default async function VacunacionPage({
  searchParams,
}: VacunacionPageProps): Promise<JSX.Element> {
  // Obtener token del server client (la sesión ya fue validada en el layout;
  // se vuelve a verificar aquí como defensa en profundidad — fail-closed).
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // Precargar el calendario completo y el listado de fichas en paralelo.
  // El listado de fichas determina qué vacunas tienen ficha publicada, para
  // que el enlace del nombre en el calendario apunte a la ficha de vacuna en
  // lugar de a la ficha de fármaco.
  const [schedule, vaccineList] = await Promise.all([
    getVaccinationSchedule(session.access_token),
    listVaccines(session.access_token).catch(() => []),
  ]);

  // Conjunto de vaccine_key con ficha publicada. Permite O(1) en el render.
  const fichaKeys = new Set(vaccineList.map((v) => v.vaccine_key));

  return (
    <main
      className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6"
      aria-labelledby="vaccination-heading"
    >
      {/* Encabezado de la sección */}
      <div className="flex items-center gap-3">
        <Syringe
          aria-hidden={true}
          className="h-7 w-7 text-primary"
        />
        <h1
          id="vaccination-heading"
          className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl"
        >
          Calendario de Vacunación
        </h1>
      </div>

      <p className="mt-2 text-sm text-text-muted">
        Esquema Nacional de Inmunizaciones — NTS N° 246-MINSA/DGIESP-2026.
        Referencia para enfermeros y profesionales de la salud en Perú.
      </p>

      {/* Control de tabs Calendario | Fichas (componente cliente) */}
      <VacunasModuleTabs />

      {/* Acordeón interactivo por ciclo de vida (componente cliente).
          focusVaccineKey proviene del query param ?vaccine=<key>: selecciona
          el grupo, expande el item y hace scroll hasta la vacuna indicada. */}
      <VaccinationScheduleView
        schedule={schedule}
        fichaKeys={fichaKeys}
        focusVaccineKey={searchParams.vaccine}
      />

      {/* Disclaimer legal — obligatorio por norma y criterio clínico */}
      <footer
        role="contentinfo"
        aria-label="Fuente normativa y aviso legal del calendario de vacunación"
        className="mt-10 border-t border-border pt-4 text-xs text-text-muted"
      >
        <p>
          <strong>Fuente:</strong> NTS N° 246-MINSA/DGIESP-2026 — Esquema
          Nacional de Inmunizaciones. Referencia oficial; no reemplaza el
          criterio clínico ni la versión vigente de la norma.
        </p>
      </footer>
    </main>
  );
}
