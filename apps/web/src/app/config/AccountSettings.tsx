"use client";

/**
 * Edición de cuenta en la página de configuración — Edubba.
 *
 * Permite al usuario actualizar:
 *   - Nombre completo (user_metadata.full_name).
 *   - Correo electrónico (dispara verificación por Supabase).
 *
 * La CONTRASEÑA NO se cambia aquí: vive en la sección Seguridad (`ConfigSecurity`)
 * para evitar duplicación en la página de configuración.
 *
 * Cuenta demo: la edición se deshabilita para no romper el acceso compartido.
 * Toda la lógica usa el browser client de Supabase (`auth.updateUser`).
 */

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  validateEmail,
  validateFullName,
  MAX_FULL_NAME_LENGTH,
  MAX_EMAIL_LENGTH,
} from "@/lib/validation";

/** Props del editor de cuenta. */
interface AccountSettingsProps {
  initialFullName: string;
  initialEmail: string;
  /** Si es la cuenta demo, la edición queda deshabilitada. */
  isDemo: boolean;
}

/** Estado de feedback de un formulario. */
type Feedback = { type: "ok" | "error"; message: string } | null;

/**
 * Secciones "Cuenta" (nombre/email) y "Seguridad" (contraseña) editables.
 *
 * @param props valores iniciales y flag de cuenta demo
 * @returns los formularios de edición de cuenta
 */
export function AccountSettings({
  initialFullName,
  initialEmail,
  isDemo,
}: AccountSettingsProps): JSX.Element {
  const router = useRouter();
  const [fullName, setFullName] = useState(initialFullName);
  const [email, setEmail] = useState(initialEmail);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountFeedback, setAccountFeedback] = useState<Feedback>(null);

  /**
   * Guarda nombre y/o email. El cambio de email dispara un correo de
   * verificación gestionado por Supabase.
   */
  async function handleSaveAccount(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAccountFeedback(null);

    const nameError = validateFullName(fullName);
    const emailError = validateEmail(email);
    if (nameError || emailError) {
      setAccountFeedback({ type: "error", message: nameError ?? emailError ?? "" });
      return;
    }

    setAccountLoading(true);
    try {
      const supabase = createClient();
      const emailChanged = email.trim() !== initialEmail;
      const { error } = await supabase.auth.updateUser({
        email: emailChanged ? email.trim() : undefined,
        data: { full_name: fullName.trim() },
      });
      if (error) {
        setAccountFeedback({ type: "error", message: error.message });
        return;
      }
      // updateUser cambia el user_metadata, pero el JWT vigente aún tiene el
      // nombre viejo. Refrescamos la sesión (nuevo JWT con el metadata nuevo) y
      // re-renderizamos para que /api/me (vía ensureUser) tome el nombre nuevo.
      await supabase.auth.refreshSession();
      router.refresh();
      setAccountFeedback({
        type: "ok",
        message: emailChanged
          ? "Datos guardados. Revisá tu correo para confirmar el nuevo email."
          : "Datos guardados.",
      });
    } catch {
      setAccountFeedback({ type: "error", message: "No se pudo guardar. Intentá de nuevo." });
    } finally {
      setAccountLoading(false);
    }
  }

  const inputClass =
    "min-h-[44px] w-full rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <div className="space-y-6">
      {isDemo && (
        <div className="flex items-start gap-2 rounded-xl border border-severity-mild/40 bg-severity-mild/10 px-4 py-3 text-sm text-text">
          <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-severity-mild" />
          <span>Cuenta demo: la edición está deshabilitada para mantener el acceso compartido.</span>
        </div>
      )}

      {/* Sección Cuenta */}
      <form onSubmit={(e) => void handleSaveAccount(e)} className="space-y-4">
        <h2 className="font-display text-sm font-semibold text-text">Cuenta</h2>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cfg-name" className="text-sm font-medium text-text-muted">
            Nombre completo
          </label>
          <input
            id="cfg-name"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            disabled={isDemo}
            maxLength={MAX_FULL_NAME_LENGTH}
            autoComplete="name"
            className={inputClass}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cfg-email" className="text-sm font-medium text-text-muted">
            Correo electrónico
          </label>
          <input
            id="cfg-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isDemo}
            maxLength={MAX_EMAIL_LENGTH}
            autoComplete="email"
            className={inputClass}
          />
        </div>

        {accountFeedback && <FeedbackLine feedback={accountFeedback} />}

        {!isDemo && (
          <button
            type="submit"
            disabled={accountLoading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
          >
            {accountLoading && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            Guardar cambios
          </button>
        )}
      </form>
    </div>
  );
}

/**
 * Línea de feedback (éxito/error) reutilizable.
 *
 * @param props feedback a mostrar
 * @returns la línea de estado accesible
 */
function FeedbackLine({ feedback }: { feedback: NonNullable<Feedback> }): JSX.Element {
  const isOk = feedback.type === "ok";
  return (
    <p
      role={isOk ? "status" : "alert"}
      className={`flex items-start gap-2 text-sm ${isOk ? "text-severity-none" : "text-severity-severe"}`}
    >
      {isOk ? (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <span>{feedback.message}</span>
    </p>
  );
}
