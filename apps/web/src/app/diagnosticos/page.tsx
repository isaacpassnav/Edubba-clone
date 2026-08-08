"use client";

/**
 * Ruta `/diagnosticos` — buscador de diagnósticos CIE-11 (OMS) en Edubba.
 *
 * Contenido:
 *   - Encabezado con título y subtítulo.
 *   - Selector de disciplina: Médico (CIE-11) / Enfermería (NANDA) / Salud mental.
 *     Gateado por plan: solo el plan "ilimitado", admins y revisores pueden cambiar
 *     de disciplina; el resto ve su disciplina por profesión y las otras bloqueadas.
 *   - Lente Médico (CIE-11): funcional — buscador con debounce 350 ms, llama a
 *     GET /api/diagnoses/search con Bearer token y lista resultados.
 *   - Lente Enfermería (NANDA) y Salud mental: placeholder "Próximamente".
 *   - Disclaimer al pie.
 *
 * Accesibilidad:
 *   - Selector de disciplina: role="radiogroup", cada opción role="radio".
 *   - Input con label oculta, aria-busy, aria-live para resultados.
 *   - Targets ≥ 44 × 44 px en todos los controles interactivos.
 *   - Focus visible en todos los controles.
 *
 * Modos de estado del buscador: idle | loading | results | empty | error | unauthenticated.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ClipboardList,
  Lock,
  Loader2,
  Search,
  Stethoscope,
} from "lucide-react";
import Link from "next/link";
import { EmptyStateNotice } from "@/components/common/EmptyStateNotice";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";
import type { Profession } from "@medex/types";

// ---------------------------------------------------------------------------
// Tipos locales (no modificar @medex/types)
// ---------------------------------------------------------------------------

/**
 * Resultado de búsqueda de diagnóstico CIE-11 devuelto por la API.
 * Coincide con el contrato GET /api/diagnoses/search.
 */
interface DiagnosisResult {
  /** Código alfanumérico CIE-11, ej. "5A11". */
  code: string;
  /** Título en español del diagnóstico. */
  title: string;
  /** UUID interno del diagnóstico en Edubba. */
  id: string;
  /** URI canónica de la OMS para este código. */
  uri: string;
}

/** Disciplina de búsqueda seleccionada por el usuario. */
type Discipline = "medico" | "enfermeria" | "salud_mental";

/**
 * Capítulo CIE-11 al que se restringe la búsqueda según la disciplina.
 * - medico → sin filtro (toda la clasificación).
 * - salud_mental → Capítulo 6 (trastornos mentales, del comportamiento o del
 *   neurodesarrollo). "06" es el valor exacto que exige la OMS.
 *
 * @param discipline disciplina activa
 * @returns el número de capítulo ("06") o undefined para no filtrar
 */
function chapterForDiscipline(discipline: Discipline): string | undefined {
  return discipline === "salud_mental" ? "06" : undefined;
}

/** Estado del buscador CIE-11. */
type SearchState =
  | "idle"
  | "loading"
  | "results"
  | "empty"
  | "error"
  | "unauthenticated";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/** Milisegundos de debounce para el input de búsqueda. */
const DEBOUNCE_MS = 350;

/** Mínimo de caracteres para lanzar la búsqueda (coincide con la API: 400 si q < 2). */
const MIN_QUERY_LENGTH = 2;

/** Descriptor de cada opción de disciplina para el selector. */
interface DisciplineOption {
  value: Discipline;
  label: string;
  shortLabel: string;
}

/** Opciones del selector de disciplina. */
const DISCIPLINE_OPTIONS: DisciplineOption[] = [
  { value: "medico", label: "Médico (CIE-11)", shortLabel: "Médico" },
  { value: "enfermeria", label: "Enfermería (NANDA)", shortLabel: "Enfermería" },
  { value: "salud_mental", label: "Salud mental", shortLabel: "Salud mental" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Devuelve la disciplina por defecto según la profesión del usuario.
 * - physician → medico
 * - nurse → enfermeria
 * - psychologist → salud_mental
 * - pharmacist / other / null → medico
 *
 * @param profession profesión del usuario o null si no está disponible
 * @returns disciplina por defecto para ese perfil
 */
function defaultDiscipline(
  profession: Profession | null,
  hasMentalHealth: boolean,
): Discipline {
  if (profession === "nurse") return "enfermeria";
  if (profession === "psychologist" && hasMentalHealth) return "salud_mental";
  return "medico";
}

/**
 * Indica si una disciplina está BLOQUEADA para el usuario.
 *
 * - Médico (CIE-11): nunca bloqueada — baseline con datos libres de la OMS,
 *   accesible a todo usuario autenticado.
 * - Salud mental: requiere el módulo `mental_health` (la MISMA puerta que
 *   Psicofármacos): plan profesional/ilimitado con profesión clínica, trial
 *   activo, o rol admin/revisor (a quienes el backend les da todos los módulos).
 * - Enfermería: placeholder (NANDA pendiente de licencia) — no se bloquea aquí;
 *   muestra "próximamente".
 *
 * @param discipline disciplina a evaluar
 * @param hasMentalHealth si el perfil incluye el módulo mental_health
 * @returns true si la disciplina debe mostrarse bloqueada
 */
function isDisciplineLocked(
  discipline: Discipline,
  hasMentalHealth: boolean,
): boolean {
  return discipline === "salud_mental" && !hasMentalHealth;
}

// ---------------------------------------------------------------------------
// Sub-componente: Placeholder de disciplina no funcional
// ---------------------------------------------------------------------------

/** Props del placeholder de disciplina no implementada. */
interface DisciplinePlaceholderProps {
  discipline: Discipline;
}

/**
 * Tarjeta de "Próximamente" para disciplinas aún no implementadas.
 *
 * @param props la disciplina que muestra el placeholder
 * @returns el bloque de contenido placeholder
 */
function DisciplinePlaceholder({
  discipline,
}: DisciplinePlaceholderProps): JSX.Element {
  const isNanda = discipline === "enfermeria";

  return (
    <div
      role="status"
      aria-label={
        isNanda
          ? "Enfermería NANDA: próximamente"
          : "Salud mental CIE-11 / DSM: próximamente"
      }
      className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center"
    >
      <ClipboardList
        aria-hidden={true}
        className="h-8 w-8 text-text-muted opacity-50"
      />
      <p className="font-display text-base font-semibold text-text">
        Próximamente
      </p>
      <p className="max-w-xs text-sm text-text-muted">
        {isNanda
          ? "Diagnósticos NANDA-I para enfermería. Requiere licencia NANDA International."
          : "Clasificación CIE-11 Capítulo 6 y DSM-5. En preparación con revisores especializados."}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Página de Diagnósticos CIE-11 de Edubba.
 * Módulo educativo de referencia — no constituye diagnóstico clínico.
 *
 * @returns la página `/diagnosticos`
 */
export default function DiagnosticosPage(): JSX.Element {
  const headingId = useId();
  const selectorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Perfil del usuario (módulos + profesión). Se trae DIRECTAMENTE de /api/me
  // porque esta página vive FUERA del MeProvider (que solo envuelve el header),
  // así que useMeContext() aquí devolvería siempre el perfil nulo por defecto.
  // `meModules === null` ⇒ aún cargando.
  const [meModules, setMeModules] = useState<string[] | null>(null);
  const [meProfession, setMeProfession] = useState<Profession | null>(null);

  // Disciplina activa, inicializada una vez que el perfil esté disponible.
  const [discipline, setDiscipline] = useState<Discipline>("medico");
  const [disciplineInitialized, setDisciplineInitialized] = useState(false);

  // Estado del buscador CIE-11.
  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [results, setResults] = useState<DiagnosisResult[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Token de sesión (null = cargando, "" = sin sesión).
  const [token, setToken] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Inicializar disciplina por defecto una vez que el perfil está listo.
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (meModules !== null && !disciplineInitialized) {
      const hasMH = meModules.includes("mental_health");
      setDiscipline(defaultDiscipline(meProfession, hasMH));
      setDisciplineInitialized(true);
    }
  }, [meModules, meProfession, disciplineInitialized]);

  // ---------------------------------------------------------------------------
  // Cargar token de sesión + perfil (/api/me) al montar.
  // ---------------------------------------------------------------------------

  useEffect(() => {
    async function loadSession(): Promise<void> {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const accessToken = session?.access_token ?? "";
        setToken(accessToken);

        if (accessToken.length === 0) {
          // Sin sesión: perfil vacío (médico abierto, salud mental bloqueada).
          setMeModules([]);
          return;
        }

        // Trae módulos + profesión directamente (esta página no está bajo MeProvider).
        try {
          const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
          const res = await fetch(`${apiBase}/api/me`, {
            headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
          });
          if (res.ok) {
            const me = (await res.json()) as {
              modules?: string[];
              profession?: Profession | null;
            };
            setMeModules(me.modules ?? []);
            setMeProfession(me.profession ?? null);
          } else {
            setMeModules([]);
          }
        } catch {
          setMeModules([]);
        }
      } catch {
        setToken("");
        setMeModules([]);
      }
    }
    void loadSession();
  }, []);

  // Detectar estado de no autenticado para el buscador.
  useEffect(() => {
    if (token === "") {
      setSearchState("unauthenticated");
    }
  }, [token]);

  // ---------------------------------------------------------------------------
  // Lógica de búsqueda CIE-11 con debounce.
  // ---------------------------------------------------------------------------

  /**
   * Ejecuta la búsqueda contra la API con el token activo.
   *
   * @param q texto a buscar (ya validado con mínimo de longitud)
   * @param accessToken token Bearer de Supabase
   * @param chapter capítulo CIE-11 opcional para acotar la búsqueda (ej. "06")
   */
  const performSearch = useCallback(
    async (q: string, accessToken: string, chapter?: string): Promise<void> => {
      setSearchState("loading");
      setErrorMessage(null);

      try {
        const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
        const chapterParam =
          chapter !== undefined ? `&chapter=${encodeURIComponent(chapter)}` : "";
        const url = `${apiBase}/api/diagnoses/search?q=${encodeURIComponent(q)}${chapterParam}`;

        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/json",
          },
        });

        if (response.status === 503) {
          setErrorMessage(
            "El módulo de diagnósticos aún no está configurado. Intenta más tarde.",
          );
          setSearchState("error");
          return;
        }

        if (!response.ok) {
          let detail = "";
          try {
            const json = (await response.json()) as { message?: string };
            detail = json.message ?? "";
          } catch {
            // cuerpo no es JSON — ignorar
          }
          throw new Error(
            detail.length > 0
              ? detail
              : `Error ${response.status} al buscar diagnósticos.`,
          );
        }

        const data = (await response.json()) as DiagnosisResult[];
        setResults(data);
        setSearchState(data.length > 0 ? "results" : "empty");
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : "Error inesperado. Intenta de nuevo.";
        setErrorMessage(msg);
        setSearchState("error");
      }
    },
    [],
  );

  /**
   * Maneja cambios en el input de búsqueda con debounce.
   * Si la consulta queda vacía o por debajo del mínimo, resetea al estado idle.
   *
   * @param value texto actual del input
   */
  function handleQueryChange(value: string): void {
    setQuery(value);

    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
    }

    if (value.trim().length < MIN_QUERY_LENGTH) {
      setSearchState(token === "" ? "unauthenticated" : "idle");
      setResults([]);
      setErrorMessage(null);
      return;
    }

    if (token === null || token === "") {
      setSearchState("unauthenticated");
      return;
    }

    const chapter = chapterForDiscipline(discipline);
    debounceRef.current = setTimeout(() => {
      void performSearch(value.trim(), token, chapter);
    }, DEBOUNCE_MS);
  }

  // Cancelar debounce pendiente al desmontar.
  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Gating de disciplina.
  // ---------------------------------------------------------------------------

  // Acceso al módulo de salud mental (misma puerta que Psicofármacos).
  const hasMentalHealth = (meModules ?? []).includes("mental_health");
  // Hay alguna disciplina bloqueada para mostrar la nota de gating.
  const hasLockedDiscipline = DISCIPLINE_OPTIONS.some((o) =>
    isDisciplineLocked(o.value, hasMentalHealth),
  );

  /**
   * Cambia la disciplina activa si no está bloqueada.
   * Resetea la búsqueda al cambiar de disciplina.
   *
   * @param next disciplina seleccionada
   */
  function handleDisciplineChange(next: Discipline): void {
    if (isDisciplineLocked(next, hasMentalHealth)) return;
    setDiscipline(next);
    setQuery("");
    setResults([]);
    setSearchState(token === "" ? "unauthenticated" : "idle");
    setErrorMessage(null);
    // Devuelve el foco al input de búsqueda al cambiar de disciplina.
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  const isSearchLoading = searchState === "loading";

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <main
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <Stethoscope
          aria-hidden={true}
          className="h-7 w-7 text-primary"
        />
        <h1
          id={headingId}
          className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl"
        >
          Diagnósticos
        </h1>
      </div>
      <p className="mt-2 text-sm text-text-muted">
        Clasificación CIE-11 (OMS) en español — referencia educativa para
        profesionales de la salud.
      </p>

      {/* Selector de disciplina */}
      <div className="mt-6" id={selectorId}>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">
          Disciplina
        </p>
        <div
          role="radiogroup"
          aria-label="Seleccionar disciplina de diagnóstico"
          aria-describedby={
            hasLockedDiscipline ? "discipline-gate-hint" : undefined
          }
          className="flex flex-wrap gap-2"
        >
          {DISCIPLINE_OPTIONS.map((option) => {
            const isActive = discipline === option.value;
            const isLocked = isDisciplineLocked(option.value, hasMentalHealth);

            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isActive}
                aria-disabled={isLocked}
                aria-label={
                  isLocked
                    ? `${option.label} — requiere el módulo de Salud Mental (plan Profesional o superior)`
                    : option.label
                }
                onClick={() => handleDisciplineChange(option.value)}
                disabled={isLocked}
                className={[
                  "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-medium transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  isActive
                    ? "border-primary bg-primary/10 text-primary"
                    : isLocked
                      ? "cursor-not-allowed border-border bg-surface text-text-muted opacity-50"
                      : "border-border bg-surface text-text-muted hover:border-primary/50 hover:text-text",
                ].join(" ")}
              >
                {isLocked && (
                  <Lock
                    aria-hidden={true}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                )}
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>

        {/* Nota de gating: salud mental requiere el módulo mental_health. */}
        {hasLockedDiscipline && meModules !== null && (
          <p
            id="discipline-gate-hint"
            className="mt-2 text-xs text-text-muted"
            role="note"
          >
            La lente de{" "}
            <span className="font-medium text-text">Salud mental</span> requiere
            el plan Profesional o superior (módulo Salud Mental).
          </p>
        )}
      </div>

      {/* Lente activo — Médico (toda la CIE-11) y Salud mental (Cap. 6) usan el
          mismo buscador; solo cambia el filtro de capítulo que envía la página. */}
      {(discipline === "medico" || discipline === "salud_mental") && (
        <DiagnosticoCie11Search
          inputRef={inputRef}
          query={query}
          searchState={searchState}
          results={results}
          errorMessage={errorMessage}
          isSearchLoading={isSearchLoading}
          onQueryChange={handleQueryChange}
          discipline={discipline}
        />
      )}

      {discipline === "enfermeria" && (
        <DisciplinePlaceholder discipline="enfermeria" />
      )}

      {/* Disclaimer */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Referencia educativa (CIE-11, OMS). No constituye diagnostico clinico
        ni reemplaza la evaluacion de un profesional de la salud habilitado.
      </p>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Sub-componente: Buscador CIE-11 funcional
// ---------------------------------------------------------------------------

/** Props del buscador CIE-11. */
interface Cie11SearchProps {
  /** Ref del input, para devolver el foco al cambiar de disciplina. */
  inputRef: React.RefObject<HTMLInputElement>;
  /** Texto actual del input. */
  query: string;
  /** Estado actual del buscador. */
  searchState: SearchState;
  /** Resultados de la última búsqueda exitosa. */
  results: DiagnosisResult[];
  /** Mensaje de error, si aplica. */
  errorMessage: string | null;
  /** True mientras la petición está en curso. */
  isSearchLoading: boolean;
  /** Callback al cambiar el texto del input. */
  onQueryChange: (value: string) => void;
  /** Disciplina activa (ajusta el placeholder de ejemplos). */
  discipline: Discipline;
}

/**
 * Buscador funcional de diagnósticos CIE-11.
 * Muestra los estados idle, loading, results, empty, error y unauthenticated.
 *
 * @param props propiedades del buscador CIE-11
 * @returns el buscador con todos sus estados visuales
 */
function DiagnosticoCie11Search({
  inputRef,
  query,
  searchState,
  results,
  errorMessage,
  isSearchLoading,
  onQueryChange,
  discipline,
}: Cie11SearchProps): JSX.Element {
  const inputId = useId();
  const statusId = useId();
  const placeholder =
    discipline === "salud_mental"
      ? "Buscar: depresión, ansiedad, TDAH, esquizofrenia..."
      : "Buscar: diabetes, hipertension, fractura...";

  return (
    <section aria-label="Buscador de diagnósticos CIE-11" className="mt-6">
      {/* Input de búsqueda */}
      <label htmlFor={inputId} className="sr-only">
        Buscar diagnóstico CIE-11 en español
      </label>
      <div
        className={[
          "flex items-center gap-2 rounded-2xl border bg-surface px-4 py-2 transition-colors",
          "focus-within:border-primary",
          searchState === "unauthenticated"
            ? "border-border opacity-60"
            : "border-border",
        ].join(" ")}
      >
        {isSearchLoading ? (
          <Loader2
            aria-hidden={true}
            className="h-5 w-5 shrink-0 animate-spin text-primary"
          />
        ) : (
          <Search
            aria-hidden={true}
            className="h-5 w-5 shrink-0 text-text-muted"
          />
        )}
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          disabled={searchState === "unauthenticated"}
          aria-busy={isSearchLoading}
          aria-controls={statusId}
          aria-label="Buscar diagnóstico CIE-11 en español"
          className="h-11 w-full bg-transparent text-text placeholder:text-text-muted focus:outline-none disabled:cursor-not-allowed"
        />
      </div>

      {/* Área de resultados / estados */}
      <div
        id={statusId}
        role="status"
        aria-live="polite"
        aria-atomic={false}
        className="mt-4"
      >
        {/* Sin autenticación */}
        {searchState === "unauthenticated" && (
          <div className="rounded-2xl border border-border bg-surface px-6 py-8 text-center">
            <p className="text-sm text-text-muted">
              Inicia sesion para usar Diagnosticos.
            </p>
          </div>
        )}

        {/* Idle: indicación de uso */}
        {searchState === "idle" && (
          <p className="px-1 text-xs text-text-muted">
            Escribe al menos 2 caracteres para buscar en CIE-11.
          </p>
        )}

        {/* Loading: spinner accesible (ya indicado por aria-busy en el input) */}
        {searchState === "loading" && (
          <div className="flex items-center gap-2 px-1 py-2 text-sm text-text-muted">
            <Loader2
              aria-hidden={true}
              className="h-4 w-4 animate-spin"
            />
            Buscando...
          </div>
        )}

        {/* Error */}
        {searchState === "error" && errorMessage !== null && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
          >
            <AlertCircle
              aria-hidden={true}
              className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Sin resultados — aviso estructurado + CTA feedback (no un vacío seco) */}
        {searchState === "empty" && (
          <EmptyStateNotice
            title={`Sin resultados para «${query.trim()}»`}
            description="No encontramos diagnósticos que coincidan. Prueba con otro término, un sinónimo o el código CIE-11. Seguimos ampliando la cobertura de la clasificación."
            feedbackHint="¿Crees que falta un diagnóstico o quieres reportar algo? Cuéntanos con el botón de comentarios (abajo a la derecha)."
          />
        )}

        {/* Lista de resultados */}
        {searchState === "results" && results.length > 0 && (
          <ul
            aria-label={`${results.length} diagnósticos encontrados`}
            className="flex flex-col gap-2"
          >
            {results.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/diagnosticos/${encodeURIComponent(item.id)}?code=${encodeURIComponent(item.code)}&title=${encodeURIComponent(item.title)}`}
                  aria-label={`Ver detalle de ${item.code} ${item.title}`}
                  className={[
                    "w-full text-left",
                    "flex min-h-[44px] items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3",
                    "transition-colors hover:border-primary/50 hover:bg-surface-elevated",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  ].join(" ")}
                >
                  {/* Badge de código CIE-11 */}
                  <span
                    aria-hidden={true}
                    className="mt-0.5 shrink-0 rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary"
                  >
                    {item.code}
                  </span>

                  {/* Título del diagnóstico */}
                  <span className="text-sm text-text">{item.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
