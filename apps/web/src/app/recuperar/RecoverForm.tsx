"use client";

/**
 * Formulario de recuperación de contraseña de Edubba.
 *
 * Maneja dos modos en una sola página `/recuperar`:
 *
 * MODO "solicitar" (por defecto, sin sesión de recuperación activa):
 *   - El usuario ingresa su email.
 *   - Se llama a `supabase.auth.resetPasswordForEmail` con `redirectTo`
 *     apuntando a `/auth/callback?next=/recuperar` para que el callback de
 *     Supabase establezca la sesión y redirija de vuelta aquí.
 *   - Tras enviar se muestra un mensaje genérico (sin revelar si el email
 *     existe, por seguridad).
 *
 * MODO "restablecer" (cuando hay sesión PASSWORD_RECOVERY activa):
 *   - Detectado via `onAuthStateChange` con evento `PASSWORD_RECOVERY`.
 *   - Se muestran los campos nueva contraseña + confirmar.
 *   - Se llama a `supabase.auth.updateUser({ password })`.
 *   - Tras el éxito redirige a `/login?msg=password_updated`.
 *
 * Validación con helpers de `@/lib/validation` (validateEmail,
 * validateNewPassword, validateConfirmPassword).
 * ARIA completo: labels, aria-invalid, aria-describedby, min 44px.
 * Toggle mostrar/ocultar contraseña igual que en LoginForm.
 */

import { useState, useEffect, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  validateEmail,
  validateNewPassword,
  validateConfirmPassword,
} from "@/lib/validation";

/** Modos del formulario de recuperación. */
type RecoverMode = "solicitar" | "restablecer";

/** Estados de UI del formulario. */
type RecoverState = "idle" | "loading" | "sent" | "success" | "error";

/** Errores de validación por campo. */
interface RecoverFieldErrors {
  /** Error en el campo de email (modo solicitar). */
  email: string | null;
  /** Error en el campo de nueva contraseña (modo restablecer). */
  password: string | null;
  /** Error en el campo de confirmación (modo restablecer). */
  confirmPassword: string | null;
}

/**
 * Formulario de recuperación de contraseña con doble modo:
 * solicitar enlace y restablecer desde el enlace recibido.
 *
 * @returns el formulario de recuperación listo para montar
 */
export function RecoverForm(): JSX.Element {
  const router = useRouter();

  // Determina si hay una sesión PASSWORD_RECOVERY activa.
  const [mode, setMode] = useState<RecoverMode>("solicitar");
  const [state, setState] = useState<RecoverState>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<RecoverFieldErrors>({
    email: null,
    password: null,
    confirmPassword: null,
  });

  const supabase = createClient();

  /**
   * Escucha el evento PASSWORD_RECOVERY de Supabase para cambiar al modo
   * restablecer. Supabase emite este evento cuando el usuario hace clic en el
   * enlace del correo y la sesión de recuperación queda activa en el navegador.
   */
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setMode("restablecer");
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Envía la solicitud de restablecimiento de contraseña por email.
   * No revela si el correo existe en la base de datos.
   *
   * @param event evento de submit
   */
  async function handleRequestSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setErrorMsg(null);

    // Validación del email antes de llamar a Supabase.
    const emailError = validateEmail(email);
    setFieldErrors((prev) => ({ ...prev, email: emailError }));
    if (emailError !== null) {
      return;
    }

    setState("loading");

    try {
      // `redirectTo` apunta al callback de Supabase que establece la sesión
      // y redirige a `/recuperar` donde se mostrará el modo restablecer.
      const origin = window.location.origin;
      const redirectTo = `${origin}/auth/callback?next=/recuperar`;

      // Supabase envía el correo si el email existe; si no, devuelve igualmente
      // éxito para no revelar si el email está registrado (seguridad por diseño).
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo },
      );

      if (error) {
        setErrorMsg(
          "No se pudo enviar el correo. Intentá de nuevo en unos minutos.",
        );
        setState("error");
        return;
      }

      // Mensaje genérico: no revelamos si el email existe.
      setState("sent");
    } catch {
      setErrorMsg("Ocurrió un error inesperado. Intentá de nuevo.");
      setState("error");
    }
  }

  /**
   * Actualiza la contraseña del usuario autenticado con sesión PASSWORD_RECOVERY.
   *
   * @param event evento de submit
   */
  async function handleResetSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setErrorMsg(null);

    // Validación de los campos de contraseña.
    const passwordError = validateNewPassword(password);
    const confirmError = validateConfirmPassword(password, confirmPassword);
    setFieldErrors((prev) => ({
      ...prev,
      password: passwordError,
      confirmPassword: confirmError,
    }));
    if (passwordError !== null || confirmError !== null) {
      return;
    }

    setState("loading");

    try {
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMsg(
          "No se pudo actualizar la contraseña. El enlace puede haber expirado.",
        );
        setState("error");
        return;
      }

      setState("success");
      // Pequeña pausa para que el usuario vea el mensaje de éxito antes de
      // redirigir al login.
      window.setTimeout(() => {
        router.push("/login?msg=password_updated");
      }, 1800);
    } catch {
      setErrorMsg("Ocurrió un error inesperado. Intentá de nuevo.");
      setState("error");
    }
  }

  const emailId = "recover-email";
  const passwordId = "recover-password";
  const confirmPasswordId = "recover-confirm-password";
  const isLoading = state === "loading";

  // --- Estado: solicitud enviada ---
  if (state === "sent") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-4 text-center"
      >
        <CheckCircle2 aria-hidden="true" className="h-12 w-12 text-severity-none" />
        <h1 className="font-display text-lg font-semibold text-text">
          Revisá tu correo
        </h1>
        <p className="text-sm text-text-muted">
          Te enviamos un correo para restablecer tu contraseña. Hacé clic en el
          enlace para continuar.
        </p>
        <p className="text-xs text-text-muted">
          ¿No lo encontrás? Revisá la carpeta de spam.
        </p>
        <Link
          href="/login"
          className="mt-2 text-sm font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary"
        >
          Volver al inicio de sesión
        </Link>
      </div>
    );
  }

  // --- Estado: contraseña actualizada con éxito ---
  if (state === "success") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-4 text-center"
      >
        <CheckCircle2 aria-hidden="true" className="h-12 w-12 text-severity-none" />
        <h2 className="font-display text-lg font-semibold text-text">
          Contraseña actualizada
        </h2>
        <p className="text-sm text-text-muted">
          Tu contraseña fue restablecida correctamente. Redirigiendo al inicio
          de sesión…
        </p>
      </div>
    );
  }

  // --- Modo restablecer: nueva contraseña ---
  if (mode === "restablecer") {
    return (
      <form
        onSubmit={(e) => void handleResetSubmit(e)}
        noValidate
        aria-label="Formulario para establecer nueva contraseña"
        className="flex flex-col gap-5"
      >
        <div>
          <h1 className="font-display text-xl font-semibold text-text">
            Nueva contraseña
          </h1>
          <p className="mt-1 text-sm text-text-muted">
            Ingresá tu nueva contraseña para acceder a Edubba.
          </p>
        </div>

        {/* Error de la API */}
        {state === "error" && errorMsg !== null && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
          >
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
            />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Nueva contraseña */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={passwordId} className="text-sm font-medium text-text">
            Nueva contraseña
          </label>
          <div className="relative">
            <input
              id={passwordId}
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  password: validateNewPassword(password),
                  confirmPassword:
                    confirmPassword.length > 0
                      ? validateConfirmPassword(password, confirmPassword)
                      : prev.confirmPassword,
                }))
              }
              required
              autoComplete="new-password"
              aria-required="true"
              aria-invalid={fieldErrors.password !== null}
              aria-describedby={
                fieldErrors.password ? `${passwordId}-error` : undefined
              }
              placeholder="Mínimo 8 caracteres"
              className={`min-h-[44px] w-full rounded-xl border bg-surface py-2.5 pl-4 pr-12 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
                fieldErrors.password
                  ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
                  : "border-border focus-visible:border-primary focus-visible:ring-primary"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Eye aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          </div>
          {fieldErrors.password !== null && (
            <p
              id={`${passwordId}-error`}
              role="alert"
              className="text-xs text-severity-severe"
            >
              {fieldErrors.password}
            </p>
          )}
        </div>

        {/* Confirmar contraseña */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={confirmPasswordId}
            className="text-sm font-medium text-text"
          >
            Confirmar contraseña
          </label>
          <div className="relative">
            <input
              id={confirmPasswordId}
              type={showConfirmPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  confirmPassword: validateConfirmPassword(
                    password,
                    confirmPassword,
                  ),
                }))
              }
              required
              autoComplete="new-password"
              aria-required="true"
              aria-invalid={fieldErrors.confirmPassword !== null}
              aria-describedby={
                fieldErrors.confirmPassword
                  ? `${confirmPasswordId}-error`
                  : undefined
              }
              placeholder="Repetí tu contraseña"
              className={`min-h-[44px] w-full rounded-xl border bg-surface py-2.5 pl-4 pr-12 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
                fieldErrors.confirmPassword
                  ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
                  : "border-border focus-visible:border-primary focus-visible:ring-primary"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((v) => !v)}
              aria-label={
                showConfirmPassword ? "Ocultar contraseña" : "Mostrar contraseña"
              }
              aria-pressed={showConfirmPassword}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {showConfirmPassword ? (
                <EyeOff aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Eye aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          </div>
          {fieldErrors.confirmPassword !== null && (
            <p
              id={`${confirmPasswordId}-error`}
              role="alert"
              className="text-xs text-severity-severe"
            >
              {fieldErrors.confirmPassword}
            </p>
          )}
        </div>

        {/* Botón principal */}
        <button
          type="submit"
          disabled={isLoading}
          aria-busy={isLoading}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoading && (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          )}
          {isLoading ? "Actualizando…" : "Actualizar contraseña"}
        </button>
      </form>
    );
  }

  // --- Modo solicitar (default): pedir email ---
  return (
    <form
      onSubmit={(e) => void handleRequestSubmit(e)}
      noValidate
      aria-label="Formulario para solicitar restablecimiento de contraseña"
      className="flex flex-col gap-5"
    >
      <div>
        <h1 className="font-display text-xl font-semibold text-text">
          Recuperar contraseña
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          Ingresá tu correo y te enviamos un enlace para restablecerla.
        </p>
      </div>

      {/* Error de la API */}
      {state === "error" && errorMsg !== null && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
          />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Campo de email */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={emailId} className="text-sm font-medium text-text">
          Correo electrónico
        </label>
        <input
          id={emailId}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() =>
            setFieldErrors((prev) => ({
              ...prev,
              email: validateEmail(email),
            }))
          }
          required
          autoComplete="email"
          aria-required="true"
          aria-invalid={fieldErrors.email !== null}
          aria-describedby={
            fieldErrors.email ? `${emailId}-error` : undefined
          }
          placeholder="nombre@hospital.com"
          className={`min-h-[44px] w-full rounded-xl border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
            fieldErrors.email
              ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
              : "border-border focus-visible:border-primary focus-visible:ring-primary"
          }`}
        />
        {fieldErrors.email !== null && (
          <p
            id={`${emailId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.email}
          </p>
        )}
      </div>

      {/* Botón principal */}
      <button
        type="submit"
        disabled={isLoading}
        aria-busy={isLoading}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isLoading && (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        )}
        {isLoading ? "Enviando…" : "Enviar enlace"}
      </button>

      {/* Volver al login */}
      <p className="text-center text-sm text-text-muted">
        <Link
          href="/login"
          className="font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary"
        >
          Volver al inicio de sesión
        </Link>
      </p>
    </form>
  );
}
