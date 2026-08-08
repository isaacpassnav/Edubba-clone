/**
 * EmptyStateNotice — aviso de "estado vacío" profesional y reutilizable de Edubba.
 *
 * Reemplaza los vacíos "secos" (un texto crudo "sin resultados") por un mensaje
 * estructurado que: explica que el catálogo se sigue ampliando, opcionalmente
 * recuerda que NUNCA reemplaza el juicio clínico, y anima al usuario a dejar su
 * observación en el botón de comentarios (el FeedbackWidget flotante, abajo a la
 * derecha). Se usa en módulos como interacciones y diagnósticos.
 *
 * Accesibilidad: se renderiza como `section` con `aria-label` = título; los
 * íconos son decorativos (`aria-hidden`).
 */

import { Info, MessageSquarePlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/** Props de `EmptyStateNotice`. */
interface EmptyStateNoticeProps {
  /** Título corto del estado vacío. */
  title: string;
  /** Mensaje principal (1–2 frases) explicando el vacío. */
  description: string;
  /**
   * Si es `true`, añade la advertencia clínica: el resultado vacío no descarta
   * información no registrada y nunca reemplaza el juicio clínico. Usar en
   * módulos de contenido clínico (ej. interacciones).
   */
  clinical?: boolean;
  /**
   * Texto del CTA de feedback. Por defecto invita a usar el botón de comentarios.
   * Pasar `null` para ocultar el CTA.
   */
  feedbackHint?: string | null;
  /** Ícono principal (por defecto `Info`). */
  icon?: LucideIcon;
}

/** Texto por defecto del CTA de feedback (apunta al FeedbackWidget flotante). */
const DEFAULT_FEEDBACK_HINT =
  "¿Tienes una observación o crees que falta algo? Compártela con el botón de comentarios (abajo a la derecha).";

/**
 * Aviso estructurado de estado vacío con CTA de feedback.
 *
 * @param props título, descripción y opciones (clínico, CTA, ícono)
 * @returns la tarjeta de estado vacío
 */
export function EmptyStateNotice({
  title,
  description,
  clinical = false,
  feedbackHint = DEFAULT_FEEDBACK_HINT,
  icon: Icon = Info,
}: EmptyStateNoticeProps): JSX.Element {
  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-border bg-surface p-5"
    >
      <div className="flex items-start gap-3">
        <Icon
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 text-primary"
        />
        <div className="space-y-2 text-sm">
          <p className="font-display text-base font-semibold text-text">
            {title}
          </p>
          <p className="text-text-muted">{description}</p>
          {clinical && (
            <p className="text-text-muted">
              Esto <span className="font-medium text-text">no descarta</span> que
              exista información aún no registrada y{" "}
              <span className="font-medium text-text">
                nunca reemplaza el juicio clínico
              </span>
              .
            </p>
          )}
          {feedbackHint && (
            <p className="flex items-start gap-1.5 text-text-muted">
              <MessageSquarePlus
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              />
              <span>{feedbackHint}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
