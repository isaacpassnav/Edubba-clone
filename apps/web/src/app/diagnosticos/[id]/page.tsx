"use client";

/**
 * Ruta `/diagnosticos/[id]` — ficha de detalle de un diagnóstico CIE-11 (OMS).
 *
 * Página propia (no modal), consistente con el detalle de calculadoras y
 * fármacos. Carga GET /api/diagnoses/:id con el Bearer token de Supabase y
 * muestra: definición, sinónimos, entidades incluidas, exclusiones, ubicación
 * en la clasificación (padre/hijos navegables por enlace) y especificadores.
 *
 * Autosuficiente: el enlace a la OMS es solo cita de fuente al pie. La
 * navegación a padre/hijos usa rutas reales, por lo que el botón "atrás" del
 * navegador funciona de forma natural.
 *
 * El header (AppHeader) y la verificación de sesión los aporta el layout padre
 * `/diagnosticos/layout.tsx`.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";

// ---------------------------------------------------------------------------
// Tipos locales (no tocar @medex/types)
// ---------------------------------------------------------------------------

/** Referencia breve a una entidad CIE-11 (jerarquía navegable). */
interface DiagnosisRef {
  id: string;
  code: string;
  title: string;
}

/** Eje de post-coordinación en lenguaje llano. */
interface DiagnosisSpecifier {
  label: string;
  required: boolean;
}

/** Detalle completo de un diagnóstico CIE-11. */
interface DiagnosisDetail {
  id: string;
  code: string;
  title: string;
  classKind: string;
  definition: string | null;
  synonyms: string[];
  includes: string[];
  excludes: string[];
  parent: DiagnosisRef | null;
  children: DiagnosisRef[];
  specifiers: DiagnosisSpecifier[];
  browserUrl: string | null;
}

/** Estado de carga del detalle. */
type DetailState =
  | "loading"
  | "loaded"
  | "not_found"
  | "unconfigured"
  | "unauthenticated"
  | "error";

/** Etiqueta legible del tipo de clase CIE-11. */
const CLASS_KIND_LABEL: Record<string, string> = {
  chapter: "Capítulo",
  block: "Bloque",
  category: "Categoría",
};

// ---------------------------------------------------------------------------
// Hook: carga del detalle (incluye obtención de token)
// ---------------------------------------------------------------------------

/**
 * Carga el detalle de un diagnóstico CIE-11: obtiene el token de Supabase y
 * hace fetch a GET /api/diagnoses/:id. Se re-ejecuta cuando cambia el id.
 *
 * @param id id de la entidad CIE-11
 * @returns estado, datos y mensaje de error
 */
function useDiagnosisDetail(id: string): {
  state: DetailState;
  detail: DiagnosisDetail | null;
  errorMessage: string | null;
} {
  const [state, setState] = useState<DetailState>("loading");
  const [detail, setDetail] = useState<DiagnosisDetail | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setState("loading");
    setDetail(null);
    setErrorMessage(null);

    let token = "";
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      token = session?.access_token ?? "";
    } catch {
      token = "";
    }

    if (token.length === 0) {
      setState("unauthenticated");
      return;
    }

    try {
      const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
      const response = await fetch(
        `${apiBase}/api/diagnoses/${encodeURIComponent(id)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        },
      );

      if (response.status === 404) {
        setState("not_found");
        setErrorMessage("Diagnóstico no encontrado.");
        return;
      }
      if (response.status === 503) {
        setState("unconfigured");
        setErrorMessage(
          "El módulo de diagnósticos aún no está configurado. Intenta más tarde.",
        );
        return;
      }
      if (!response.ok) {
        let detailMsg = "";
        try {
          const json = (await response.json()) as { message?: string };
          detailMsg = json.message ?? "";
        } catch {
          // cuerpo no es JSON
        }
        throw new Error(
          detailMsg.length > 0
            ? detailMsg
            : `Error ${response.status} al cargar el diagnóstico.`,
        );
      }

      const data = (await response.json()) as DiagnosisDetail;
      setDetail(data);
      setState("loaded");
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Error inesperado. Intenta de nuevo.",
      );
      setState("error");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  return { state, detail, errorMessage };
}

// ---------------------------------------------------------------------------
// Sub-componentes
// ---------------------------------------------------------------------------

/** Props del contenedor expandible genérico. */
interface ExpandableProps<T> {
  items: readonly T[];
  initialCount: number;
  renderItem: (item: T, index: number) => JSX.Element;
  containerClassName: string;
}

/**
 * Lista que muestra `initialCount` ítems y revela el resto con "Ver N más".
 *
 * @param props ítems, límite inicial, render y clase de contenedor
 * @returns el contenedor con el control de expandir/colapsar
 */
function Expandable<T>({
  items,
  initialCount,
  renderItem,
  containerClassName,
}: ExpandableProps<T>): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, initialCount);
  const remaining = items.length - initialCount;

  return (
    <>
      <div className={containerClassName}>{shown.map(renderItem)}</div>
      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 inline-flex min-h-[32px] items-center rounded text-xs font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {expanded ? "Ver menos" : `Ver ${remaining} más`}
        </button>
      )}
    </>
  );
}

/** Encabezado de sección consistente. */
function SectionHeading({ children }: { children: string }): JSX.Element {
  return (
    <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
      {children}
    </h2>
  );
}

/**
 * Construye el href de la ficha de otra entidad, propagando code/title para
 * un encabezado instantáneo mientras carga.
 *
 * @param ref referencia a la entidad destino
 * @returns la ruta `/diagnosticos/[id]` con query de code y title
 */
function refHref(ref: DiagnosisRef): string {
  return `/diagnosticos/${encodeURIComponent(ref.id)}?code=${encodeURIComponent(
    ref.code,
  )}&title=${encodeURIComponent(ref.title)}`;
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

/** Props de la página de detalle (ruta dinámica `[id]`). */
interface DiagnosisDetailPageProps {
  params: { id: string };
  searchParams: { code?: string; title?: string };
}

/**
 * Página de detalle de un diagnóstico CIE-11.
 *
 * @param props parámetros de ruta (id) y query (code/title para header instantáneo)
 * @returns la página `/diagnosticos/[id]`
 */
export default function DiagnosisDetailPage({
  params,
  searchParams,
}: DiagnosisDetailPageProps): JSX.Element {
  const { state, detail, errorMessage } = useDiagnosisDetail(params.id);

  const displayCode = detail?.code ?? searchParams.code ?? "";
  const displayTitle = detail?.title ?? searchParams.title ?? "";
  const kindLabel =
    detail !== null ? CLASS_KIND_LABEL[detail.classKind] ?? null : null;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      {/* Volver al buscador */}
      <Link
        href="/diagnosticos"
        className="inline-flex items-center gap-1.5 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        Volver a Diagnósticos
      </Link>

      {/* Encabezado */}
      <header className="mt-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {kindLabel !== null && (
            <span className="rounded-md bg-surface-elevated px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-text-muted">
              {kindLabel}
            </span>
          )}
          {displayCode.length > 0 && (
            <span
              aria-label={`Código CIE-11: ${displayCode}`}
              className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary"
            >
              {displayCode}
            </span>
          )}
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          {displayTitle.length > 0 ? displayTitle : "Diagnóstico"}
        </h1>
      </header>

      {/* Estados de carga / error */}
      {state === "loading" && (
        <div
          role="status"
          aria-label="Cargando detalle del diagnóstico"
          className="mt-8 flex items-center gap-3 text-sm text-text-muted"
        >
          <Loader2 aria-hidden={true} className="h-5 w-5 animate-spin text-primary" />
          Cargando información…
        </div>
      )}

      {state === "unauthenticated" && (
        <div className="mt-8 rounded-2xl border border-border bg-surface px-6 py-8 text-center">
          <p className="text-sm text-text-muted">
            Inicia sesión para ver el detalle del diagnóstico.
          </p>
        </div>
      )}

      {(state === "not_found" ||
        state === "unconfigured" ||
        state === "error") &&
        errorMessage !== null && (
          <div
            role="alert"
            className="mt-8 flex items-start gap-3 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-4 text-sm text-text"
          >
            <AlertCircle
              aria-hidden={true}
              className="mt-0.5 h-5 w-5 shrink-0 text-severity-severe"
            />
            <span>{errorMessage}</span>
          </div>
        )}

      {/* Contenido */}
      {state === "loaded" && detail !== null && (
        <div className="mt-8 flex flex-col gap-8">
          {/* Definición */}
          <section>
            <SectionHeading>Definición</SectionHeading>
            {detail.definition !== null && detail.definition.trim().length > 0 ? (
              <p className="whitespace-pre-line text-sm leading-relaxed text-text">
                {detail.definition}
              </p>
            ) : (
              <div className="space-y-1.5">
                {detail.parent !== null && (
                  <p className="text-sm leading-relaxed text-text">
                    Categoría dentro de «{detail.parent.title}» que agrupa las
                    entidades listadas más abajo.
                  </p>
                )}
                <p className="text-xs italic text-text-muted">
                  La CIE-11 no publica una definición formal para esta entidad.
                </p>
              </div>
            )}
          </section>

          {/* También conocido como */}
          {detail.synonyms.length > 0 && (
            <section>
              <SectionHeading>También conocido como</SectionHeading>
              <Expandable
                items={detail.synonyms}
                initialCount={8}
                containerClassName="flex flex-wrap gap-1.5"
                renderItem={(term, i) => (
                  <span
                    key={`${term}-${i}`}
                    className="rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs text-text-muted"
                  >
                    {term}
                  </span>
                )}
              />
            </section>
          )}

          {/* Incluye */}
          {detail.includes.length > 0 && (
            <section>
              <SectionHeading>Incluye</SectionHeading>
              <Expandable
                items={detail.includes}
                initialCount={5}
                containerClassName="flex flex-col gap-1.5"
                renderItem={(term, i) => (
                  <div
                    key={`${term}-${i}`}
                    className="flex items-start gap-2 text-sm text-text"
                  >
                    <span
                      aria-hidden={true}
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                    />
                    {term}
                  </div>
                )}
              />
            </section>
          )}

          {/* No incluye */}
          {detail.excludes.length > 0 && (
            <section>
              <SectionHeading>No incluye (codificar aparte)</SectionHeading>
              <Expandable
                items={detail.excludes}
                initialCount={5}
                containerClassName="flex flex-col gap-1.5"
                renderItem={(term, i) => (
                  <div
                    key={`${term}-${i}`}
                    className="flex items-start gap-2 text-sm text-text-muted"
                  >
                    <span
                      aria-hidden={true}
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-border"
                    />
                    {term}
                  </div>
                )}
              />
              <p className="mt-2 text-xs text-text-muted">
                Las entidades aquí se clasifican con otro código distinto a este.
              </p>
            </section>
          )}

          {/* Ubicación en la clasificación */}
          {(detail.parent !== null || detail.children.length > 0) && (
            <section>
              <SectionHeading>Ubicación en la clasificación</SectionHeading>
              <div className="flex flex-col gap-1.5">
                {detail.parent !== null && (
                  <Link
                    href={refHref(detail.parent)}
                    className="group flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={`Ir a la categoría superior: ${detail.parent.code} ${detail.parent.title}`}
                  >
                    {detail.parent.code.length > 0 && (
                      <span className="shrink-0 rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
                        {detail.parent.code}
                      </span>
                    )}
                    <span className="flex-1 text-sm text-text-muted group-hover:text-text">
                      {detail.parent.title}
                    </span>
                    <ChevronRight
                      aria-hidden={true}
                      className="h-4 w-4 shrink-0 text-text-muted"
                    />
                  </Link>
                )}

                {/* Entidad actual */}
                <div
                  className="ml-3 flex items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2"
                  aria-current="true"
                >
                  {displayCode.length > 0 && (
                    <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                      {displayCode}
                    </span>
                  )}
                  <span className="flex-1 text-sm font-medium text-text">
                    {displayTitle}
                  </span>
                  <span className="shrink-0 text-[11px] text-text-muted">
                    estás aquí
                  </span>
                </div>

                {/* Hijos */}
                {detail.children.length > 0 && (
                  <div className="ml-6">
                    <Expandable
                      items={detail.children}
                      initialCount={5}
                      containerClassName="flex flex-col gap-1.5"
                      renderItem={(child) => (
                        <Link
                          key={child.id}
                          href={refHref(child)}
                          className="group flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 transition-colors hover:border-primary/50 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          aria-label={`Ir al diagnóstico: ${child.code} ${child.title}`}
                        >
                          {child.code.length > 0 && (
                            <span className="shrink-0 rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
                              {child.code}
                            </span>
                          )}
                          <span className="flex-1 text-sm text-text-muted group-hover:text-text">
                            {child.title}
                          </span>
                          <ChevronRight
                            aria-hidden={true}
                            className="h-4 w-4 shrink-0 text-text-muted"
                          />
                        </Link>
                      )}
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Especificadores adicionales */}
          {detail.specifiers.length > 0 && (
            <section>
              <SectionHeading>Especificadores adicionales</SectionHeading>
              <p className="mb-2 text-sm text-text-muted">
                Este diagnóstico permite especificar:
              </p>
              <ul className="flex flex-col gap-1.5">
                {detail.specifiers.map((spec, i) => (
                  <li
                    key={`${spec.label}-${i}`}
                    className="flex items-start gap-2 text-sm text-text"
                  >
                    <span
                      aria-hidden={true}
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                    />
                    <span>
                      {spec.label}
                      {spec.required && (
                        <span className="ml-1 text-xs text-text-muted">
                          (requerido para una codificación completa)
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Fuente OMS (secundaria) */}
          {detail.browserUrl != null && detail.browserUrl.length > 0 && (
            <a
              href={detail.browserUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-text-muted underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ExternalLink aria-hidden={true} className="h-3 w-3 shrink-0" />
              Ver en el navegador oficial de la OMS
            </a>
          )}
        </div>
      )}

      {/* Disclaimer */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Información basada en la CIE-11 (OMS), un sistema de clasificación y
        codificación con fines estadísticos, no una guía de diagnóstico ni
        tratamiento. Contenido educativo; no sustituye el juicio clínico.
      </p>
    </main>
  );
}
