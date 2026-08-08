/**
 * Panel de feedback y soporte — Edubba Admin.
 *
 * Server Component que lista todos los ítems de feedback enviados por
 * los usuarios (bugs, sugerencias, calificaciones).
 *
 * Solo accesible para super admins (is_admin). Si el fetch devuelve 403,
 * se muestra un aviso amable en vez de un crash.
 *
 * Patrón idéntico a `/admin/page.tsx`:
 *   1. Verifica sesión (redirect /login si no hay).
 *   2. Llama a listFeedback con el access_token.
 *   3. Renderiza la tabla/lista.
 */

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Bug, Inbox, MessageSquare, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { listFeedback, type FeedbackItem } from "@/lib/admin-api";

// ---------------------------------------------------------------------------
// Helpers de presentación
// ---------------------------------------------------------------------------

/**
 * Devuelve el icono Lucide adecuado para cada tipo de feedback.
 *
 * @param type tipo del ítem de feedback
 * @returns nodo JSX con el icono y su color semántico
 */
function TypeIcon({ type }: { type: FeedbackItem["type"] }): JSX.Element {
  if (type === "bug") {
    return <Bug aria-hidden={true} className="h-4 w-4 text-severity-severe" />;
  }
  if (type === "sugerencia") {
    return (
      <MessageSquare aria-hidden={true} className="h-4 w-4 text-primary" />
    );
  }
  // rating
  return <Star aria-hidden={true} className="h-4 w-4 text-amber-400" />;
}

/**
 * Badge de tipo de feedback con color semántico.
 *
 * @param type tipo del ítem
 * @returns el badge visual
 */
function TypeBadge({ type }: { type: FeedbackItem["type"] }): JSX.Element {
  const MAP: Record<
    FeedbackItem["type"],
    { label: string; className: string }
  > = {
    bug: {
      label: "Problema",
      className: "bg-severity-severe/10 text-severity-severe",
    },
    sugerencia: {
      label: "Sugerencia",
      className: "bg-primary/10 text-primary",
    },
    rating: {
      label: "Calificación",
      className: "bg-amber-500/10 text-amber-400",
    },
  };
  const { label, className } = MAP[type];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${className}`}
    >
      <TypeIcon type={type} />
      {label}
    </span>
  );
}

/**
 * Renderiza estrellas para una calificación numérica.
 *
 * @param rating valor de 1 a 5, o null si no aplica
 * @returns las estrellas coloreadas o un guión
 */
function StarRating({ rating }: { rating: number | null }): JSX.Element {
  if (rating === null) {
    return <span className="text-text-muted">—</span>;
  }
  return (
    <span
      aria-label={`${rating} de 5 estrellas`}
      className="flex items-center gap-0.5"
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden={true}
          className={`h-3.5 w-3.5 ${
            star <= rating
              ? "fill-amber-400 text-amber-400"
              : "text-border"
          }`}
        />
      ))}
    </span>
  );
}

/**
 * Formatea una fecha ISO 8601 a formato legible en español.
 *
 * @param iso cadena ISO 8601
 * @returns fecha formateada, ej. "17 jun 2026, 14:30"
 */
function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-PE", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

// ---------------------------------------------------------------------------
// Página principal
// ---------------------------------------------------------------------------

/**
 * Página del panel de feedback y soporte (solo super admin).
 *
 * @returns el listado de feedback con filtros y estado vacío
 */
export default async function AdminFeedbackPage(): Promise<JSX.Element> {
  // 1. Verificar sesión.
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    redirect("/login");
  }

  // 2. Obtener feedback — maneja 403 (no admin) con aviso amable.
  let feedbackItems: FeedbackItem[] = [];
  let isForbidden = false;

  try {
    feedbackItems = await listFeedback(session.access_token);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("403")) {
      isForbidden = true;
    } else {
      // Error de red u otro: mostrar vacío con nota.
      feedbackItems = [];
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  if (isForbidden) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
        <BackLink />
        <div className="mt-8 flex flex-col items-center gap-3 py-16 text-center">
          <Inbox
            aria-hidden={true}
            className="h-10 w-10 text-text-muted opacity-40"
          />
          <p className="font-medium text-text">Sin acceso</p>
          <p className="text-sm text-text-muted">
            Solo el super administrador puede ver el feedback de los usuarios.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <BackLink />

      {/* Encabezado */}
      <div className="mb-8 mt-4">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          Feedback y soporte
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          {feedbackItems.length > 0
            ? `${feedbackItems.length} ítem${feedbackItems.length !== 1 ? "s" : ""} recibido${feedbackItems.length !== 1 ? "s" : ""}`
            : "Sin ítems de feedback aún"}
        </p>
      </div>

      {/* Estado vacío */}
      {feedbackItems.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface py-16 text-center">
          <Inbox
            aria-hidden={true}
            className="h-10 w-10 text-text-muted opacity-40"
          />
          <p className="font-medium text-text">
            Nada por aquí todavía
          </p>
          <p className="max-w-xs text-sm text-text-muted">
            Cuando los usuarios envíen comentarios, bugs o calificaciones
            aparecerán aquí.
          </p>
        </div>
      )}

      {/* Lista de ítems */}
      {feedbackItems.length > 0 && (
        <ul
          aria-label="Lista de feedback"
          className="flex flex-col gap-3"
        >
          {feedbackItems.map((item) => (
            <li
              key={item.id}
              className="rounded-2xl border border-border bg-surface px-5 py-4"
            >
              {/* Fila superior: tipo + rating + fecha */}
              <div className="flex flex-wrap items-center gap-2">
                <TypeBadge type={item.type} />
                {item.type === "rating" && (
                  <StarRating rating={item.rating} />
                )}
                {/* Status badge */}
                <span className="ml-auto rounded-full bg-surface-elevated px-2 py-0.5 text-xs font-medium text-text-muted">
                  {item.status}
                </span>
                <time
                  dateTime={item.created_at}
                  className="text-xs text-text-muted"
                  title={item.created_at}
                >
                  {formatDate(item.created_at)}
                </time>
              </div>

              {/* Mensaje */}
              {item.message !== null && item.message.length > 0 && (
                <p className="mt-3 text-sm text-text leading-relaxed whitespace-pre-wrap break-words">
                  {item.message}
                </p>
              )}

              {/* Metadatos: ruta + email */}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
                {item.route !== null && (
                  <span>
                    Página:{" "}
                    <span className="font-mono">{item.route}</span>
                  </span>
                )}
                {item.email !== null && (
                  <span>
                    Usuario:{" "}
                    <span className="font-medium text-text">{item.email}</span>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Enlace de retorno al panel de administración.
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
      <ArrowLeft aria-hidden={true} className="h-4 w-4" />
      Panel de Revisión
    </Link>
  );
}
