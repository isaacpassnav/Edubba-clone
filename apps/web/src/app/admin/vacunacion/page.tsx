/**
 * Panel de revisión del Calendario de Vacunación — Edubba Admin (`/admin/vacunacion`).
 *
 * Server Component de SOLO LECTURA para el revisor médico y el super admin.
 * Muestra TODAS las entradas del calendario (published + pending) agrupadas por
 * ciclo de vida, incluyendo los campos INTERNOS de curación que el usuario final
 * NUNCA ve: `internal_notes` (notas del equipo/revisor), `ocr_flags` (banderas de
 * curación), `med_drug_id` (id interno del catálogo) y `review_status`.
 *
 * Junto a cada entrada se muestra también la observación PÚBLICA (`notes`) para que
 * el revisor compare qué ve el usuario vs. qué queda en interno.
 *
 * Acceso: el layout `/admin` ya gatea a is_admin || is_reviewer. El endpoint
 * `/api/admin/vaccination-schedule` aplica además ReviewerGuard. Si el fetch
 * devuelve 403, se muestra un aviso amable.
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, EyeOff, Info, Lock, Syringe } from "lucide-react";
import type { VaccineReviewEntry, VaccineReviewResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { listVaccinationReview } from "@/lib/admin-api";

/**
 * Página del panel de revisión del calendario de vacunación.
 *
 * @returns el listado agrupado con los campos internos de curación
 */
export default async function AdminVacunacionPage(): Promise<JSX.Element> {
  // 1. Verificar sesión — redirect a /login si no autenticado.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Cargar el calendario para revisión — maneja 403 (sin rol) con aviso amable.
  let schedule: VaccineReviewResponse = [];
  let isForbidden = false;

  try {
    schedule = await listVaccinationReview(session.access_token);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("403")) {
      isForbidden = true;
    } else {
      schedule = [];
    }
  }

  if (isForbidden) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <BackLink />
        <div className="mt-8 flex flex-col items-center gap-3 py-16 text-center">
          <Lock aria-hidden="true" className="h-10 w-10 text-text-muted opacity-40" />
          <p className="font-medium text-text">Sin acceso</p>
          <p className="text-sm text-text-muted">
            Solo administradores y revisores médicos pueden ver esta sección.
          </p>
        </div>
      </div>
    );
  }

  // Conteos para el encabezado.
  const totalEntries = schedule.reduce((sum, g) => sum + g.entries.length, 0);
  const pendingEntries = schedule.reduce(
    (sum, g) => sum + g.entries.filter((e) => e.review_status === "pending").length,
    0,
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <BackLink />

      {/* Encabezado */}
      <div className="mb-6 mt-4">
        <div className="flex items-center gap-3">
          <Syringe aria-hidden={true} className="h-6 w-6 text-primary" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
            Calendario de Vacunación
          </h1>
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {totalEntries} entrada{totalEntries !== 1 ? "s" : ""} en el esquema
          {pendingEntries > 0 ? ` · ${pendingEntries} pendiente${pendingEntries !== 1 ? "s" : ""}` : ""}
        </p>
      </div>

      {/* Aviso de privacidad para el revisor */}
      <div className="mb-6 flex items-start gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text-muted">
        <EyeOff aria-hidden={true} className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span>
          Vista interna de revisión. Las{" "}
          <span className="font-medium text-text">notas internas</span>, las{" "}
          <span className="font-medium text-text">banderas de curación</span> y el{" "}
          <span className="font-medium text-text">id de catálogo</span> NUNCA se
          muestran al usuario final; solo aparecen aquí.
        </span>
      </div>

      {/* Estado vacío */}
      {schedule.length === 0 ? (
        <div role="status" className="py-16 text-center text-sm text-text-muted">
          No se pudo cargar el calendario o no hay entradas registradas.
        </div>
      ) : (
        <div className="space-y-8">
          {schedule.map((group) => (
            <section key={group.group} aria-label={group.label}>
              <h2 className="mb-3 font-display text-base font-semibold text-text">
                {group.label}{" "}
                <span className="text-sm font-normal text-text-muted">
                  ({group.entries.length})
                </span>
              </h2>
              <div className="space-y-3">
                {group.entries.map((entry) => (
                  <ReviewEntryCard key={entry.id} entry={entry} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tarjeta de una entrada (solo lectura)
// ---------------------------------------------------------------------------

/**
 * Tarjeta de revisión de una entrada del calendario.
 *
 * Muestra los datos de cabecera (vacuna, edad, dosis), badges de estado, la
 * observación pública y, destacados, los campos internos de curación.
 *
 * @param props entrada del calendario con campos internos
 * @returns la tarjeta de revisión
 */
function ReviewEntryCard({ entry }: { entry: VaccineReviewEntry }): JSX.Element {
  const hasInternal =
    (entry.internal_notes !== null && entry.internal_notes.trim().length > 0) ||
    entry.ocr_flags.length > 0;

  return (
    <article className="rounded-xl border border-border bg-surface p-4">
      {/* Cabecera: nombre + badges */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold leading-snug text-text">
          {entry.vaccine_label}
        </h3>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {entry.review_status === "pending" ? (
            <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              Pendiente
            </Badge>
          ) : (
            <Badge className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              Publicada
            </Badge>
          )}
          {entry.is_conditional && (
            <Badge className="border-primary/40 bg-primary/10 text-primary">
              Condicional
            </Badge>
          )}
          {entry.is_externally_curated && (
            <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              Fuente ext.
            </Badge>
          )}
        </div>
      </div>

      {/* Resumen: edad · dosis · (grupo objetivo) */}
      <p className="mt-1 text-sm text-text-muted">
        {entry.age_label} · {entry.dose_label}
        {entry.target_group !== null ? ` · ${entry.target_group}` : ""}
      </p>

      {/* Observación pública (lo que ve el usuario) */}
      {entry.notes !== null && entry.notes.trim().length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Observación (pública)
          </p>
          <p className="mt-0.5 text-sm leading-relaxed text-text">{entry.notes}</p>
        </div>
      )}

      {/* Bloque interno — destacado */}
      {hasInternal && (
        <div className="mt-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
            <Lock aria-hidden={true} className="h-3 w-3 shrink-0" />
            Interno — no visible al usuario
          </p>
          {entry.internal_notes !== null &&
            entry.internal_notes.trim().length > 0 && (
              <p className="text-sm leading-relaxed text-text">
                {entry.internal_notes}
              </p>
            )}
          {entry.ocr_flags.length > 0 && (
            <ul className="mt-2 space-y-1">
              {entry.ocr_flags.map((flag, i) => (
                <li
                  key={i}
                  className="flex items-start gap-1.5 text-sm text-text-muted"
                >
                  <Info aria-hidden={true} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{flag}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Metadatos internos: id de catálogo + fuente */}
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-text-muted">
        <div className="flex items-center gap-1.5">
          <dt className="font-semibold">Catálogo:</dt>
          <dd className="font-mono">{entry.med_drug_id ?? "— sin ficha —"}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="font-semibold">Fuente:</dt>
          <dd>{entry.source_ref}</dd>
        </div>
      </dl>
    </article>
  );
}

/**
 * Badge genérico para los estados/flags de la tarjeta.
 *
 * @param props clase de color y contenido
 * @returns el badge
 */
function Badge({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium ${className}`}
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Helper: enlace de retorno
// ---------------------------------------------------------------------------

/**
 * Enlace de retorno al panel de administración principal.
 *
 * @returns el enlace con icono de flecha
 */
function BackLink(): JSX.Element {
  return (
    <Link
      href="/admin"
      className="inline-flex items-center gap-1.5 rounded-lg text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      aria-label="Volver al panel de administración"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      Panel de Revisión
    </Link>
  );
}
