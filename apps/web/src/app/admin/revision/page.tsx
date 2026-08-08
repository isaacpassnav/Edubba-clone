/**
 * Lista de revisiones de fichas farmacológicas pendientes.
 *
 * Server Component que obtiene y muestra todas las fichas con status=pending.
 * Cada fila enlaza al detalle de revisión `/admin/revision/[drugId]`.
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ChevronRight, FileText, AlertTriangle } from "lucide-react";
import type { DrugReviewItem } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { listReviews } from "@/lib/admin-api";
import { ReviewStatusBadge } from "@/components/admin/ReviewStatusBadge";
import { ReviewerActionBadge } from "@/components/admin/ReviewerActionBadge";

/**
 * Formatea la fecha de creación de una ficha para mostrar al usuario.
 *
 * @param isoDate fecha en formato ISO 8601
 * @returns fecha legible en es-PE
 */
function formatDate(isoDate: string): string {
  try {
    return new Date(isoDate).toLocaleDateString("es-PE", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return isoDate;
  }
}

/**
 * Página de lista de revisiones pendientes.
 *
 * @returns lista de fichas pendientes de revisión
 */
export default async function RevisionListPage(): Promise<JSX.Element> {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  let reviews: DrugReviewItem[] = [];
  let loadError = false;

  try {
    reviews = await listReviews(session.access_token, "pending");
  } catch {
    loadError = true;
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      {/* Encabezado con navegación hacia atrás */}
      <div className="mb-6 flex items-center gap-3">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Volver al dashboard de admin"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            Revisión de Fichas
          </h1>
          <p className="text-sm text-text-muted">
            {reviews.length > 0
              ? `${reviews.length} ficha${reviews.length !== 1 ? "s" : ""} pendiente${reviews.length !== 1 ? "s" : ""} de revisión`
              : "Fichas pendientes de revisión"}
          </p>
        </div>
      </div>

      {/* Estado de error al cargar */}
      {loadError && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          <AlertTriangle aria-hidden={true} className="h-4 w-4 shrink-0" />
          Error al cargar las revisiones. Intenta recargar la página.
        </div>
      )}

      {/* Estado vacío */}
      {!loadError && reviews.length === 0 && (
        <div
          className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-surface px-6 py-16 text-center"
          role="status"
          aria-label="No hay fichas pendientes de revisión"
        >
          <FileText aria-hidden={true} className="h-10 w-10 text-text-muted" />
          <div>
            <p className="font-medium text-text">Todo al dia</p>
            <p className="mt-1 text-sm text-text-muted">
              No hay fichas pendientes de revisión en este momento.
            </p>
          </div>
        </div>
      )}

      {/* Tabla de revisiones */}
      {reviews.length > 0 && (
        <div
          className="overflow-hidden rounded-2xl border border-border bg-surface"
          role="region"
          aria-label="Lista de fichas pendientes de revisión"
        >
          {/* Cabecera de la tabla (oculta en móvil) */}
          <div
            className="hidden grid-cols-[1fr_auto_auto_auto_auto] gap-4 border-b border-border bg-surface-elevated px-5 py-3 text-xs font-medium uppercase tracking-wider text-text-muted sm:grid"
            aria-hidden={true}
          >
            <span>Fármaco</span>
            <span className="text-right">Clase</span>
            <span className="text-right">Estado</span>
            <span className="text-right">Veredicto</span>
            <span className="text-right">Creado</span>
          </div>

          {/* Filas */}
          <ul role="list" aria-label="Fichas pendientes">
            {reviews.map((item: DrugReviewItem, index: number) => (
              <li key={item.drug_id}>
                <Link
                  href={`/admin/revision/${encodeURIComponent(item.drug_id)}`}
                  className={`grid grid-cols-1 gap-2 px-5 py-4 transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-center sm:gap-4 ${
                    index !== reviews.length - 1 ? "border-b border-border" : ""
                  }`}
                  aria-label={`Ver revisión de ${item.generic_name}`}
                >
                  {/* Nombre + indicador de sugerencia */}
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-text">
                      {item.generic_name}
                    </span>
                    {item.has_suggestion && (
                      <span
                        className="rounded-full bg-blue-500/20 px-2 py-0.5 text-xs font-medium text-blue-400"
                        title="El médico revisor dejó una sugerencia"
                        aria-label="Tiene sugerencia del revisor"
                      >
                        Sugerencia
                      </span>
                    )}
                  </div>

                  {/* Clase psicofarmacológica */}
                  <span className="text-sm text-text-muted sm:text-right">
                    {item.psychotropic_class ?? (
                      <span className="italic">—</span>
                    )}
                  </span>

                  {/* Badge de status */}
                  <div className="sm:flex sm:justify-end">
                    <ReviewStatusBadge status={item.status} />
                  </div>

                  {/* Badge de veredicto del revisor */}
                  <div className="sm:flex sm:justify-end">
                    {item.reviewer_action ? (
                      <ReviewerActionBadge action={item.reviewer_action} />
                    ) : (
                      <span className="text-sm text-text-muted">—</span>
                    )}
                  </div>

                  {/* Fecha + chevron */}
                  <div className="flex items-center justify-between sm:justify-end sm:gap-2">
                    <span className="text-xs text-text-muted">
                      {formatDate(item.created_at)}
                    </span>
                    <ChevronRight
                      aria-hidden={true}
                      className="h-4 w-4 text-text-muted"
                    />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
