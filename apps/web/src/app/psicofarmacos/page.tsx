/**
 * Ruta `/psicofarmacos` — índice de psicofármacos de Edubba.
 *
 * Server Component asíncrono: lee el token de sesión del server client de Supabase
 * y llama a `GET /api/drugs/psychotropics` con `Authorization: Bearer`.
 * Agrupa los ítems por `psychotropic_class` en el orden clínico establecido y
 * renderiza cada grupo como sección con encabezado y lista de cards enlazando
 * a la ficha completa en `/medicamento/[id]`.
 *
 * El gate de acceso al módulo `mental_health` lo aplica el layout padre.
 * Esta página añade un manejo amable del caso 403 (por si se llega directamente
 * con un token sin acceso al módulo).
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Pill } from "lucide-react";
import type { PsychotropicItem, PsychotropicClass } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";

// ---------------------------------------------------------------------------
// Constantes de ordenación y presentación
// ---------------------------------------------------------------------------

/**
 * Orden canónico de clases en la UI.
 * Las clases que lleguen de la API pero no estén en esta lista se
 * agrupan al final bajo la clave literal que traigan.
 */
const CLASS_ORDER: PsychotropicClass[] = [
  "Antidepresivo",
  "Antipsicótico",
  "Ansiolítico",
  "Estabilizador del ánimo",
  "Hipnótico/Sedante",
  "Psicoestimulante",
];

/**
 * Descripción corta de cada clase farmacológica para el subtítulo de sección.
 * Ayuda al profesional a identificar rápidamente el grupo clínico.
 */
const CLASS_DESCRIPTIONS: Record<PsychotropicClass, string> = {
  Antidepresivo: "ISRS, IRSN, tricíclicos y otros",
  Antipsicótico: "Típicos (1.ª gen.) y atípicos (2.ª gen.)",
  Ansiolítico: "Benzodiacepinas y no benzodiacepinas",
  "Estabilizador del ánimo": "Litio, anticonvulsivantes y otros",
  "Hipnótico/Sedante": "Para el tratamiento del insomnio",
  Psicoestimulante: "TDAH y narcolepsia",
};

// ---------------------------------------------------------------------------
// Tipos internos
// ---------------------------------------------------------------------------

/** Resultado del fetch a la API: éxito con datos o error con mensaje. */
type FetchResult =
  | { ok: true; items: PsychotropicItem[] }
  | { ok: false; status: number; message: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Obtiene la lista de psicofármacos desde la API del backend.
 * Retorna un discriminated union para separar el camino feliz del error.
 *
 * @param accessToken token de acceso JWT de Supabase del usuario
 * @returns resultado tipado: éxito con items o error con código HTTP
 */
async function fetchPsychotropics(accessToken: string): Promise<FetchResult> {
  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(`${apiBase}/api/drugs/psychotropics`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: response.statusText,
      };
    }

    const data = (await response.json()) as { items: PsychotropicItem[] };
    return { ok: true, items: data.items };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error de red desconocido";
    return { ok: false, status: 0, message };
  }
}

/**
 * Agrupa la lista de psicofármacos por `psychotropic_class` respetando el
 * orden canónico definido en `CLASS_ORDER`. Clases desconocidas se añaden
 * al final en el orden en que aparecen.
 *
 * @param items lista plana de psicofármacos
 * @returns array de tuplas `[clase, items[]]` en orden de aparición en la UI
 */
function groupByClass(
  items: PsychotropicItem[],
): [string, PsychotropicItem[]][] {
  // Mapa preservando orden de inserción.
  const map = new Map<string, PsychotropicItem[]>();

  // Inicializar con el orden canónico primero (para que las clases conocidas
  // aparezcan en el orden correcto aunque no haya datos de alguna).
  for (const cls of CLASS_ORDER) {
    map.set(cls, []);
  }

  for (const item of items) {
    const cls = item.psychotropic_class;
    const bucket = map.get(cls);
    if (bucket !== undefined) {
      bucket.push(item);
    } else {
      // Clase no conocida: añadir al mapa (aparece al final).
      map.set(cls, [item]);
    }
  }

  // Filtrar clases vacías (las que estaban en CLASS_ORDER pero sin datos).
  return Array.from(map.entries()).filter(([, bucket]) => bucket.length > 0);
}

// ---------------------------------------------------------------------------
// Componentes de presentación
// ---------------------------------------------------------------------------

/** Props de `DrugCard`. */
interface DrugCardProps {
  item: PsychotropicItem;
}

/**
 * Card-enlace de un psicofármaco individual.
 * Navega a la ficha completa en `/medicamento/[id]`.
 *
 * @param props el ítem de psicofármaco a renderizar
 * @returns el elemento interactivo con nombre, código ATC y flecha
 */
function DrugCard({ item }: DrugCardProps): JSX.Element {
  return (
    <li>
      <Link
        href={`/medicamento/${item.id}?from=psicofarmacos`}
        aria-label={`Ver ficha de ${item.generic_name}${item.atc_code ? `, código ATC ${item.atc_code}` : ""}`}
        className="group flex h-full min-h-[44px] items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate font-medium text-text group-hover:text-primary">
            {item.generic_name}
          </span>
          {/* Chip de semivida (si el fármaco está enriquecido). */}
          {item.half_life && (
            <span className="w-fit rounded bg-surface-elevated px-1.5 py-0.5 text-[11px] text-text-muted">
              t½ {item.half_life}
            </span>
          )}
          {item.atc_code && (
            <span className="text-xs text-text-muted">
              ATC {item.atc_code}
            </span>
          )}
        </div>
        <ChevronRight
          aria-hidden={true}
          className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
        />
      </Link>
    </li>
  );
}

/** Props de `ClassSection`. */
interface ClassSectionProps {
  /** Nombre de la clase farmacológica (encabezado de sección). */
  className: string;
  /** Fármacos pertenecientes a esta clase. */
  items: PsychotropicItem[];
  /** Índice de la sección (para el id del encabezado). */
  index: number;
}

/**
 * Sección de una clase farmacológica con su encabezado y lista de fármacos.
 *
 * @param props nombre de la clase, sus ítems y el índice de sección
 * @returns la sección con encabezado h2 y lista de DrugCards
 */
function ClassSection({ className, items, index }: ClassSectionProps): JSX.Element {
  const headingId = `class-heading-${index}`;
  // Descripción corta de la clase (si está en el mapa) o vacía.
  const description =
    className in CLASS_DESCRIPTIONS
      ? CLASS_DESCRIPTIONS[className as PsychotropicClass]
      : null;

  return (
    <section aria-labelledby={headingId}>
      <div className="mb-3">
        <h2
          id={headingId}
          className="font-display text-lg font-semibold text-text"
        >
          {className}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-text-muted">{description}</p>
        )}
      </div>
      <ul
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        aria-label={`Fármacos de la clase ${className}`}
      >
        {items.map((item) => (
          <DrugCard key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Página principal (Server Component)
// ---------------------------------------------------------------------------

/**
 * Página índice de Psicofármacos — Server Component.
 *
 * Obtiene la sesión desde el server client de Supabase, llama a la API con
 * Bearer token y renderiza los psicofármacos agrupados por clase clínica.
 * Maneja los casos de error (red, 403, etc.) con avisos amables, sin romper.
 *
 * @returns la página `/psicofarmacos`
 */
export default async function PsycopharmaPage(): Promise<JSX.Element> {
  // 1. Token de sesión del server client (no expone cookies al cliente).
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Fetch a la API del backend.
  const result = await fetchPsychotropics(session.access_token);

  // 3. Render del estado de error (403, red caída, etc.).
  if (!result.ok) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <div className="flex items-center gap-3">
          <Pill aria-hidden={true} className="h-7 w-7 text-primary" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Psicofármacos
          </h1>
        </div>
        <div className="mt-8 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
          <p className="text-sm font-medium text-text">
            {result.status === 403
              ? "No tenés acceso al módulo de Psicofármacos."
              : "No se pudo cargar el listado de psicofármacos."}
          </p>
          <p className="mt-1 text-sm text-text-muted">
            {result.status === 403
              ? "Este módulo requiere plan Pro o Super con acceso a Salud Mental."
              : "Verificá tu conexión e intentá recargar la página."}
          </p>
        </div>
      </main>
    );
  }

  // 4. Agrupar por clase manteniendo el orden canónico.
  const groups = groupByClass(result.items);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      {/* Encabezado de la página */}
      <div className="flex items-center gap-3">
        <Pill aria-hidden={true} className="h-7 w-7 text-primary" />
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Psicofármacos
        </h1>
      </div>
      <p className="mt-2 text-sm text-text-muted">
        Fármacos de uso en salud mental, clasificados por grupo terapéutico.
        Referencia educativa.
      </p>

      {/* Listado vacío (API devolvió 0 ítems). */}
      {groups.length === 0 && (
        <div className="mt-8 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
          <p className="text-sm text-text-muted">
            Aún no hay psicofármacos cargados. Pronto sumaremos más.
          </p>
        </div>
      )}

      {/* Secciones agrupadas por clase */}
      {groups.length > 0 && (
        <div className="mt-8 space-y-10">
          {groups.map(([cls, items], idx) => (
            <ClassSection
              key={cls}
              className={cls}
              items={items}
              index={idx}
            />
          ))}
        </div>
      )}

      {/* Disclaimer */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Referencia educativa. No constituye prescripción médica ni reemplaza la
        evaluación clínica profesional.
      </p>
    </main>
  );
}
