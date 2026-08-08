/**
 * Pagina de detalle de revision de una ficha farmacologica.
 *
 * Server Component que carga el DrugReviewDetail y delega la logica interactiva
 * a componentes cliente:
 *   - FichaSourceView: vista de solo lectura (source_en vs proposed).
 *   - FichaDiff: diff entre proposed y suggestion (para el admin).
 *   - FichaEditor: formulario editable (para el medico revisor).
 *   - AdminActions: publicar/rechazar (solo admin).
 *
 * Roles:
 *   - is_reviewer (no admin): ve comparativa source_en/proposed + formulario editable.
 *   - is_admin: ve comparativa source_en/proposed + diff proposed/suggestion + acciones.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { MeResponse } from "@medex/types";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/env";
import { getReviewDetail } from "@/lib/admin-api";
import { ReviewStatusBadge } from "@/components/admin/ReviewStatusBadge";
import { ReviewerActionBadge } from "@/components/admin/ReviewerActionBadge";
import { FichaSourceView } from "@/components/admin/FichaSourceView";
import { FichaDiff } from "@/components/admin/FichaDiff";
import { FichaEditor } from "@/components/admin/FichaEditor";
import { AdminActions } from "@/components/admin/AdminActions";
import { ReviewerFlagsAccordion } from "@/components/admin/ReviewerFlagsAccordion";

/** Props de la pagina de detalle de revision. */
interface ReviewDetailPageProps {
  params: { drugId: string };
}

/**
 * Obtiene el perfil del usuario autenticado desde el servidor.
 *
 * @param token token de acceso de Supabase
 * @returns perfil del usuario o null
 */
async function fetchMe(token: string): Promise<MeResponse | null> {
  const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(`${apiBase}/api/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as MeResponse;
  } catch {
    return null;
  }
}

/**
 * Pagina de detalle de revision de una ficha.
 *
 * @param props params con el drugId de la URL
 * @returns la pagina de detalle de revision
 */
export default async function ReviewDetailPage({
  params,
}: ReviewDetailPageProps): Promise<JSX.Element> {
  const { drugId } = params;

  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // Cargar perfil y detalle en paralelo.
  const [profile, detail] = await Promise.all([
    fetchMe(session.access_token),
    getReviewDetail(session.access_token, drugId).catch(() => null),
  ]);

  if (!detail) {
    notFound();
  }

  const isAdmin = profile?.is_admin ?? false;
  const isReviewer = (profile?.is_reviewer ?? false) && !isAdmin;

  // Contenido inicial para el editor del revisor: suggestion si existe, o proposed.
  const editorInitialContent = detail.suggestion ?? detail.proposed;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
      {/* Navegacion hacia atras */}
      <div className="mb-6 flex items-center gap-3">
        <Link
          href="/admin/revision"
          className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Volver a la lista de revisiones"
        >
          <ArrowLeft aria-hidden={true} className="h-4 w-4" />
        </Link>
        <nav aria-label="Breadcrumb">
          <ol className="flex items-center gap-1 text-sm text-text-muted">
            <li>
              <Link href="/admin/revision" className="hover:text-text">
                Revision de Fichas
              </Link>
            </li>
            <li aria-hidden={true} className="mx-1">
              /
            </li>
            <li className="text-text" aria-current="page">
              {detail.generic_name}
            </li>
          </ol>
        </nav>
      </div>

      {/* Encabezado de la ficha */}
      <div className="mb-6 rounded-2xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-text">
              {detail.generic_name}
            </h1>
            {detail.psychotropic_class && (
              <p className="mt-0.5 text-sm text-text-muted">
                {detail.psychotropic_class}
              </p>
            )}
          </div>

          {/* Badges de estado y veredicto */}
          <div className="flex flex-wrap items-center gap-2">
            <ReviewStatusBadge status={detail.status} />
            {detail.reviewer_action && (
              <ReviewerActionBadge action={detail.reviewer_action} />
            )}
          </div>
        </div>

        {/* Alertas del bot revisor — acordeon colapsado por defecto */}
        {detail.reviewer_flags.length > 0 && (
          <div className="mt-4">
            <ReviewerFlagsAccordion flags={detail.reviewer_flags} />
          </div>
        )}

        {/* Nota del revisor medico (solo si existe y hay nota) */}
        {detail.reviewer_note && (
          <div className="mt-4 rounded-lg border border-blue-500/20 bg-blue-500/10 px-4 py-3">
            <p className="mb-1 text-xs font-medium text-blue-400">
              Nota del medico revisor
            </p>
            <p className="text-sm text-text">{detail.reviewer_note}</p>
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* Vista para el medico revisor (is_reviewer && !is_admin)              */}
      {/* ------------------------------------------------------------------- */}
      {isReviewer && (
        <div className="space-y-6">
          {/* Comparativa: fuente EN vs propuesta ES */}
          <section aria-label="Comparativa de versiones">
            <h2 className="mb-4 font-display text-base font-semibold text-text">
              Comparativa de Versiones
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              <FichaSourceView
                title="Original en ingles (fuente FDA)"
                content={detail.source_en}
              />
              <FichaSourceView
                title="Propuesta en espanol (IA)"
                content={detail.proposed}
              />
            </div>
          </section>

          {/* Editor del revisor */}
          <section aria-label="Editor de sugerencia del revisor">
            <h2 className="mb-4 font-display text-base font-semibold text-text">
              Tu Sugerencia
            </h2>
            <div className="rounded-2xl border border-border bg-surface p-5">
              <FichaEditor
                drugId={detail.drug_id}
                initialContent={editorInitialContent}
                proposedContent={detail.proposed}
                hasSavedSuggestion={detail.suggestion !== null}
                initialAction={detail.reviewer_action}
                initialNote={detail.reviewer_note}
              />
            </div>
          </section>
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* Vista para el super admin (is_admin)                                 */}
      {/* ------------------------------------------------------------------- */}
      {isAdmin && (
        <div className="space-y-6">
          {/* Comparativa: source_en vs proposed */}
          <section aria-label="Comparativa ingles original vs propuesta">
            <h2 className="mb-4 font-display text-base font-semibold text-text">
              Ingles Original vs Propuesta
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              <FichaSourceView
                title="Original en ingles (fuente FDA)"
                content={detail.source_en}
              />
              <FichaSourceView
                title="Propuesta en espanol (IA)"
                content={detail.proposed}
              />
            </div>
          </section>

          {/* Diff propuesta vs sugerencia del medico revisor */}
          {detail.suggestion ? (
            <section aria-label="Diferencias entre propuesta y sugerencia del revisor">
              <h2 className="mb-4 font-display text-base font-semibold text-text">
                Diff: Propuesta vs Sugerencia del Revisor
              </h2>
              <FichaDiff
                proposed={detail.proposed}
                suggestion={detail.suggestion}
              />
            </section>
          ) : (
            <div
              className="rounded-xl border border-border bg-surface px-4 py-6 text-center text-sm text-text-muted"
              role="status"
            >
              El medico revisor aun no dejo una sugerencia de edicion.
            </div>
          )}

          {/* Acciones del admin: publicar / rechazar */}
          <section aria-label="Acciones del administrador">
            <h2 className="mb-4 font-display text-base font-semibold text-text">
              Acciones
            </h2>
            <div className="rounded-2xl border border-border bg-surface p-5">
              <AdminActions
                drugId={detail.drug_id}
                genericName={detail.generic_name}
                hasSuggestion={detail.suggestion !== null}
              />
            </div>
          </section>
        </div>
      )}

      {/* Sin rol reconocido */}
      {!isAdmin && !isReviewer && (
        <div
          role="alert"
          className="rounded-xl border border-border bg-surface px-4 py-6 text-center text-sm text-text-muted"
        >
          No tienes permisos para ver el detalle de esta revision.
        </div>
      )}
    </div>
  );
}
