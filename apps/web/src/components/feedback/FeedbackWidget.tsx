"use client";

/**
 * FeedbackWidget — widget flotante global de feedback/soporte de Edubba.
 *
 * Botón fijo en la esquina inferior derecha. Al hacer clic abre un modal
 * accesible donde el usuario puede enviar un bug, una sugerencia o una
 * calificación de 1-5 estrellas desde cualquier página de la app.
 *
 * Flujo:
 *   1. Si no hay sesión → mensaje "Inicia sesión para enviar comentarios".
 *   2. Selector de tipo (bug / sugerencia / rating).
 *   3. Según tipo: estrellas (rating) y/o textarea.
 *   4. Captura automática de la ruta actual (usePathname).
 *   5. POST /api/feedback con Bearer token → estados success/error.
 *
 * Accesibilidad:
 *   - Botón flotante ≥ 44×44 px con aria-label descriptivo.
 *   - Modal: role="dialog", aria-modal, aria-labelledby. Cierre con Esc y botón X.
 *   - Foco inicial en el primer control interactivo al abrir.
 *   - Star rating: role="radiogroup", cada estrella role="radio" con aria-checked.
 *   - Estados de carga: aria-busy, aria-live para mensajes de éxito/error.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  Star,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Tipo de feedback admitido por la API. */
type FeedbackType = "bug" | "sugerencia" | "rating";

/** Estado interno del flujo del widget. */
type WidgetState = "idle" | "loading" | "success" | "error";

/** Opciones del selector de tipo. */
const TYPE_OPTIONS: Array<{ value: FeedbackType; label: string }> = [
  { value: "bug", label: "Problema" },
  { value: "sugerencia", label: "Sugerencia" },
  { value: "rating", label: "Calificación" },
];

/** Etiquetas accesibles para cada estrella. */
const STAR_LABELS: Record<number, string> = {
  1: "1 — Muy malo",
  2: "2 — Malo",
  3: "3 — Regular",
  4: "4 — Bueno",
  5: "5 — Excelente",
};

/** Mínimo de caracteres para bug/sugerencia (debe coincidir con la API). */
const MESSAGE_MIN_LENGTH = 3;
/** Máximo de caracteres para el mensaje. */
const MESSAGE_MAX_LENGTH = 2000;

// ---------------------------------------------------------------------------
// Validación client-side (reglas idénticas al contrato de la API)
// ---------------------------------------------------------------------------

/**
 * Valida el payload antes de enviarlo.
 *
 * @param type tipo de feedback seleccionado
 * @param rating valor de estrellas (null si no aplica)
 * @param message texto del mensaje (puede ser vacío)
 * @returns string con el error, o null si es válido
 */
function validatePayload(
  type: FeedbackType,
  rating: number | null,
  message: string,
): string | null {
  if (type === "rating") {
    if (rating === null || rating < 1 || rating > 5) {
      return "Selecciona una calificación de 1 a 5 estrellas.";
    }
    return null;
  }
  // bug | sugerencia — mensaje obligatorio con mínimo 3 chars
  const trimmed = message.trim();
  if (trimmed.length < MESSAGE_MIN_LENGTH) {
    return `El mensaje debe tener al menos ${MESSAGE_MIN_LENGTH} caracteres.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

/**
 * Widget flotante global de feedback/soporte.
 *
 * Se monta una sola vez en AppHeader y aparece en todas las páginas
 * protegidas. No requiere props.
 *
 * @returns el botón flotante y el modal de feedback
 */
export function FeedbackWidget(): JSX.Element {
  const titleId = useId();
  const pathname = usePathname();

  // Estado de visibilidad del modal.
  const [isOpen, setIsOpen] = useState(false);

  // Estado de sesión: null = cargando, "" = sin sesión, token = con sesión.
  const [token, setToken] = useState<string | null>(null);

  // Controles del formulario.
  const [feedbackType, setFeedbackType] = useState<FeedbackType>("bug");
  const [rating, setRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  // Estado del envío.
  const [widgetState, setWidgetState] = useState<WidgetState>("idle");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  // Refs para gestión del foco.
  const firstControlRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);

  // ---------------------------------------------------------------------------
  // Sesión
  // ---------------------------------------------------------------------------

  /** Carga el token de sesión al montar (o cuando se abre el modal). */
  const loadSession = useCallback(async (): Promise<void> => {
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      setToken(session?.access_token ?? "");
    } catch {
      setToken("");
    }
  }, []);

  // Carga la sesión cuando se abre el modal por primera vez.
  useEffect(() => {
    if (isOpen && token === null) {
      void loadSession();
    }
  }, [isOpen, token, loadSession]);

  // ---------------------------------------------------------------------------
  // Gestión del modal
  // ---------------------------------------------------------------------------

  /** Abre el modal y pone el foco inicial en el primer control. */
  function openModal(): void {
    setIsOpen(true);
    // El foco se establece después del render, cuando el primer control existe.
    setTimeout(() => {
      firstControlRef.current?.focus();
    }, 50);
  }

  /** Cierra el modal y devuelve el foco al botón que lo abrió. */
  function closeModal(): void {
    setIsOpen(false);
    // Solo resetear el formulario si no está en success (el usuario puede querer volver a ver el resultado).
    resetForm(false);
    triggerButtonRef.current?.focus();
  }

  /** Resetea el formulario al estado inicial. */
  function resetForm(resetSuccess: boolean): void {
    if (resetSuccess || widgetState !== "success") {
      setFeedbackType("bug");
      setRating(null);
      setHoverRating(null);
      setMessage("");
      setWidgetState("idle");
      setValidationError(null);
      setApiError(null);
    }
  }

  /** Captura Escape para cerrar el modal. */
  function handleModalKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      closeModal();
    }
  }

  // ---------------------------------------------------------------------------
  // Cambio de tipo
  // ---------------------------------------------------------------------------

  /** Cambia el tipo de feedback y limpia errores. */
  function handleTypeChange(type: FeedbackType): void {
    setFeedbackType(type);
    setValidationError(null);
    setApiError(null);
    // Limpiar rating si cambia a no-rating
    if (type !== "rating") {
      setRating(null);
      setHoverRating(null);
    }
  }

  // ---------------------------------------------------------------------------
  // Envío
  // ---------------------------------------------------------------------------

  /** Envía el feedback a la API. */
  async function handleSubmit(): Promise<void> {
    setValidationError(null);
    setApiError(null);

    const error = validatePayload(feedbackType, rating, message);
    if (error !== null) {
      setValidationError(error);
      return;
    }

    setWidgetState("loading");

    try {
      const apiBase = env.NEXT_PUBLIC_API_URL.replace(/\/+$/, "");
      const body: {
        type: FeedbackType;
        rating?: number;
        message?: string;
        route: string;
      } = {
        type: feedbackType,
        route: pathname ?? "/",
      };

      if (feedbackType === "rating" && rating !== null) {
        body.rating = rating;
      }
      const trimmedMessage = message.trim();
      if (trimmedMessage.length > 0) {
        body.message = trimmedMessage;
      }

      const response = await fetch(`${apiBase}/api/feedback`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token ?? ""}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        let detail = "";
        try {
          const json = (await response.json()) as { message?: string };
          detail = json.message ?? "";
        } catch {
          // cuerpo no es JSON
        }
        throw new Error(
          detail.length > 0
            ? detail
            : `Error ${response.status} al enviar el feedback.`,
        );
      }

      setWidgetState("success");
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Error inesperado. Intenta de nuevo.";
      setApiError(message);
      setWidgetState("error");
    }
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const isLoading = widgetState === "loading";
  const displayRating = hoverRating ?? rating;

  return (
    <>
      {/* Botón flotante disparador */}
      <button
        ref={triggerButtonRef}
        type="button"
        onClick={openModal}
        aria-label="Enviar comentario o reportar problema"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-background shadow-lg transition-all hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background safe-area-inset-bottom"
        style={{ marginBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <MessageSquarePlus aria-hidden={true} className="h-5 w-5" />
      </button>

      {/* Overlay + Modal */}
      {isOpen && (
        <>
          {/* Fondo oscuro — click cierra */}
          <div
            aria-hidden={true}
            className="fixed inset-0 z-40 bg-black/50"
            onClick={closeModal}
          />

          {/* Diálogo */}
          <div
            role="dialog"
            aria-modal={true}
            aria-labelledby={titleId}
            onKeyDown={handleModalKeyDown}
            className="fixed bottom-20 right-4 z-50 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-border bg-surface shadow-2xl focus:outline-none"
            // biome-ignore lint: foco gestionado vía firstControlRef
            tabIndex={-1}
          >
            {/* Cabecera del modal */}
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h2
                id={titleId}
                className="font-display text-base font-semibold text-text"
              >
                Comentarios y soporte
              </h2>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeModal}
                aria-label="Cerrar panel de comentarios"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X aria-hidden={true} className="h-4 w-4" />
              </button>
            </div>

            {/* Cuerpo del modal */}
            <div className="px-5 py-4">
              {/* Sin sesión */}
              {token === null && (
                <div className="flex items-center gap-2 py-4 text-sm text-text-muted">
                  <Loader2
                    aria-hidden={true}
                    className="h-4 w-4 animate-spin shrink-0"
                  />
                  Verificando sesión…
                </div>
              )}

              {token === "" && (
                <div
                  role="status"
                  className="rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm text-text-muted"
                >
                  Inicia sesión para enviar comentarios.
                </div>
              )}

              {/* Estado success */}
              {token !== null && token !== "" && widgetState === "success" && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col items-center gap-3 py-6 text-center"
                >
                  <CheckCircle2
                    aria-hidden={true}
                    className="h-10 w-10 text-emerald-400"
                  />
                  <p className="font-medium text-text">
                    ¡Gracias! Recibido.
                  </p>
                  <p className="text-sm text-text-muted">
                    Tu comentario ha sido enviado y lo revisaremos pronto.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      resetForm(true);
                    }}
                    className="mt-1 text-sm font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Enviar otro comentario
                  </button>
                </div>
              )}

              {/* Formulario */}
              {token !== null && token !== "" && widgetState !== "success" && (
                <div className="flex flex-col gap-4">
                  {/* Error de API */}
                  {widgetState === "error" && apiError !== null && (
                    <div
                      role="alert"
                      aria-live="assertive"
                      className="flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
                    >
                      <AlertCircle
                        aria-hidden={true}
                        className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
                      />
                      <span>{apiError}</span>
                    </div>
                  )}

                  {/* Selector de tipo */}
                  <div
                    role="radiogroup"
                    aria-label="Tipo de comentario"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {TYPE_OPTIONS.map((option, index) => (
                      <button
                        key={option.value}
                        ref={index === 0 ? firstControlRef : undefined}
                        type="button"
                        role="radio"
                        aria-checked={feedbackType === option.value}
                        onClick={() => {
                          handleTypeChange(option.value);
                        }}
                        className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                          feedbackType === option.value
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-surface text-text-muted hover:border-primary/50 hover:text-text"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>

                  {/* Estrellas — solo para rating */}
                  {feedbackType === "rating" && (
                    <div className="flex flex-col gap-2">
                      <span
                        id="star-rating-label"
                        className="text-sm font-medium text-text"
                      >
                        Calificación
                        <span aria-hidden={true} className="ml-1 text-severity-severe">
                          *
                        </span>
                      </span>
                      <div
                        role="radiogroup"
                        aria-labelledby="star-rating-label"
                        aria-required={true}
                        className="flex gap-1"
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            role="radio"
                            aria-checked={rating === star}
                            aria-label={STAR_LABELS[star]}
                            onClick={() => {
                              setRating(star);
                              setValidationError(null);
                            }}
                            onMouseEnter={() => {
                              setHoverRating(star);
                            }}
                            onMouseLeave={() => {
                              setHoverRating(null);
                            }}
                            onFocus={() => {
                              setHoverRating(star);
                            }}
                            onBlur={() => {
                              setHoverRating(null);
                            }}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <Star
                              aria-hidden={true}
                              className={`h-6 w-6 transition-colors ${
                                (displayRating ?? 0) >= star
                                  ? "fill-amber-400 text-amber-400"
                                  : "text-border"
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Textarea — obligatorio para bug/sugerencia, opcional para rating */}
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="feedback-message"
                      className="text-sm font-medium text-text"
                    >
                      {feedbackType === "rating"
                        ? "Comentario adicional"
                        : "Cuéntanos…"}
                      {feedbackType !== "rating" && (
                        <span
                          aria-hidden={true}
                          className="ml-1 text-severity-severe"
                        >
                          *
                        </span>
                      )}
                    </label>
                    <textarea
                      id="feedback-message"
                      value={message}
                      onChange={(e) => {
                        setMessage(e.target.value);
                        if (validationError !== null)
                          setValidationError(null);
                      }}
                      maxLength={MESSAGE_MAX_LENGTH}
                      rows={4}
                      aria-required={feedbackType !== "rating"}
                      aria-invalid={validationError !== null}
                      aria-describedby={
                        validationError !== null
                          ? "feedback-message-error"
                          : "feedback-route-hint"
                      }
                      placeholder={
                        feedbackType === "bug"
                          ? "Describe el problema que encontraste…"
                          : feedbackType === "sugerencia"
                            ? "¿Qué mejorarías o añadirías?"
                            : "Opcional: cuéntanos más…"
                      }
                      className={`w-full resize-none rounded-xl border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
                        validationError !== null
                          ? "border-severity-severe focus-visible:ring-severity-severe"
                          : "border-border focus-visible:border-primary focus-visible:ring-primary"
                      }`}
                    />
                    {/* Error de validación */}
                    {validationError !== null && (
                      <p
                        id="feedback-message-error"
                        role="alert"
                        className="text-xs text-severity-severe"
                      >
                        {validationError}
                      </p>
                    )}
                    {/* Contador de caracteres */}
                    <p
                      id="feedback-route-hint"
                      className="flex items-center justify-between text-xs text-text-muted"
                      aria-live="off"
                    >
                      <span>
                        Página:{" "}
                        <span className="font-mono">{pathname ?? "/"}</span>
                      </span>
                      <span>
                        {message.length}/{MESSAGE_MAX_LENGTH}
                      </span>
                    </p>
                  </div>

                  {/* Botón de envío */}
                  <button
                    type="button"
                    onClick={() => {
                      void handleSubmit();
                    }}
                    disabled={isLoading}
                    aria-busy={isLoading}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isLoading && (
                      <Loader2
                        aria-hidden={true}
                        className="h-4 w-4 animate-spin"
                      />
                    )}
                    {isLoading ? "Enviando…" : "Enviar"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
