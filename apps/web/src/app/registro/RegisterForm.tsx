"use client";

/**
 * Formulario de registro de Edubba.
 *
 * Gestiona:
 *   - Campos: nombre completo, email, contraseña y confirmación.
 *   - Toggle segmentado "Soy: Profesional / Estudiante" con campos condicionales:
 *       · Profesional → select de profesión (nurse/physician/pharmacist/other).
 *       · Estudiante  → input de universidad (texto libre).
 *   - Validación client-side por campo: on blur + on submit.
 *   - Llamada a `supabase.auth.signUp` con `options.data` que incluye
 *     `full_name`, `role`, y según el tipo: `profession` o `university`.
 *   - Al éxito muestra estado "Revisá tu correo" (no redirige hasta verificar).
 */

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/env";
import {
  TurnstileWidget,
  type TurnstileWidgetRef,
} from "@/components/auth/TurnstileWidget";
import {
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validateNewPassword,
  validateAccountType,
  validateProfession,
  validateUniversity,
  MAX_FULL_NAME_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_UNIVERSITY_LENGTH,
  type AccountType,
} from "@/lib/validation";

/** Estados del flujo de registro. */
type RegisterState = "idle" | "loading" | "pending_verification" | "error";

/** Errores de validación por campo del formulario de registro. */
interface RegisterFieldErrors {
  fullName: string | null;
  email: string | null;
  password: string | null;
  confirmPassword: string | null;
  accountType: string | null;
  profession: string | null;
  university: string | null;
  /** Error si el usuario intenta enviar sin aceptar los Términos. */
  terms: string | null;
}

/** Errores de registro distinguidos. */
type RegisterError = "email_taken" | "weak_password" | "unknown";

/**
 * Opciones del select de profesión con etiqueta legible.
 */
const PROFESSION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "nurse", label: "Enfermero/a" },
  { value: "physician", label: "Médico/a" },
  { value: "pharmacist", label: "Farmacéutico/a" },
  { value: "psychologist", label: "Psicólogo/a o Psiquiatra" },
  { value: "other", label: "Otro" },
];

/**
 * Clasifica el error de Supabase Auth en un tipo conocido.
 *
 * @param message mensaje de error de Supabase
 * @returns tipo de error clasificado
 */
function classifyRegisterError(message: string): RegisterError {
  const lower = message.toLowerCase();
  if (
    lower.includes("already registered") ||
    lower.includes("user already exists")
  ) {
    return "email_taken";
  }
  if (lower.includes("password") && lower.includes("weak")) {
    return "weak_password";
  }
  return "unknown";
}

/**
 * Devuelve el mensaje de error legible según la causa.
 *
 * @param errorType tipo de error
 * @returns mensaje en español
 */
function getErrorMessage(errorType: RegisterError): string {
  switch (errorType) {
    case "email_taken":
      return "Ya existe una cuenta con ese correo. Intentá iniciar sesión.";
    case "weak_password":
      return "La contraseña es demasiado débil. Usá al menos 8 caracteres con letras y números.";
    case "unknown":
    default:
      return "Ocurrió un error al crear la cuenta. Intentá de nuevo.";
  }
}

/**
 * Formulario de registro con nombre completo, email, contraseña y tipo de cuenta.
 *
 * @returns el formulario de registro
 */
export function RegisterForm(): JSX.Element {
  const [state, setState] = useState<RegisterState>("idle");
  const [errorType, setErrorType] = useState<RegisterError | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  /** Tipo de cuenta: profesional o estudiante. Null si el usuario aún no eligió. */
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [profession, setProfession] = useState("");
  const [university, setUniversity] = useState("");

  /** Aceptación de Términos y Política de Privacidad — obligatorio para registrarse. */
  const [termsAccepted, setTermsAccepted] = useState(false);

  /**
   * Token de Cloudflare Turnstile. Null mientras el usuario no completa el
   * desafío o si la site key no está configurada (CAPTCHA desactivado).
   */
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  /** Error de captcha mostrado si el usuario intenta enviar sin verificarse. */
  const [captchaError, setCaptchaError] = useState<string | null>(null);
  /** Ref al widget de Turnstile para resetearlo tras un submit fallido. */
  const turnstileRef = useRef<TurnstileWidgetRef>(null);

  /** Errores de validación client-side por campo. */
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({
    fullName: null,
    email: null,
    password: null,
    confirmPassword: null,
    accountType: null,
    profession: null,
    university: null,
    terms: null,
  });

  const supabase = createClient();

  /**
   * Valida todos los campos activos y actualiza `fieldErrors`.
   * Los campos condicionales (profession/university) solo se validan según el
   * `accountType` seleccionado.
   *
   * @returns `true` si todos los campos son válidos
   */
  function validateFields(): boolean {
    const errors: RegisterFieldErrors = {
      fullName: validateFullName(fullName),
      email: validateEmail(email),
      password: validateNewPassword(password),
      confirmPassword: validateConfirmPassword(password, confirmPassword),
      accountType: validateAccountType(accountType),
      profession:
        accountType === "professional" ? validateProfession(profession) : null,
      university:
        accountType === "student" ? validateUniversity(university) : null,
      terms: termsAccepted
        ? null
        : "Debes aceptar los Términos y Condiciones para continuar.",
    };
    setFieldErrors(errors);
    return (
      errors.fullName === null &&
      errors.email === null &&
      errors.password === null &&
      errors.confirmPassword === null &&
      errors.accountType === null &&
      errors.profession === null &&
      errors.university === null &&
      errors.terms === null
    );
  }

  /**
   * Cambia el tipo de cuenta y limpia errores/valores del campo condicional anterior.
   *
   * @param type nuevo tipo de cuenta seleccionado
   */
  function handleAccountTypeChange(type: AccountType): void {
    setAccountType(type);
    // Limpia el valor y error del campo que ya no aplica.
    if (type === "professional") {
      setUniversity("");
      setFieldErrors((prev) => ({
        ...prev,
        accountType: null,
        university: null,
      }));
    } else {
      setProfession("");
      setFieldErrors((prev) => ({
        ...prev,
        accountType: null,
        profession: null,
      }));
    }
  }

  /**
   * Envía el formulario: valida y llama a `signUp`.
   *
   * @param event evento de submit
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorType(null);

    // Validación client-side por campo antes de llamar a Supabase.
    if (!validateFields()) {
      return;
    }

    // Verificación Turnstile: solo bloquea si la site key está configurada.
    const isCaptchaActive = Boolean(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
    if (isCaptchaActive && !captchaToken) {
      setCaptchaError("Completa la verificación de seguridad antes de continuar.");
      return;
    }

    setState("loading");

    try {
      // `emailRedirectTo` apunta al callback que canjea el código de verificación.
      const origin = window.location.origin;

      /**
       * Shape exacto enviado en options.data (va a user_metadata en Supabase
       * y el backend lo persiste en la tabla users):
       *   { full_name, role, profession? (solo profesional), university? (solo estudiante) }
       *
       * El campo `role` mapea a UserRole: 'professional' | 'student'.
       * Nunca se envía 'admin' desde el cliente.
       */
      const userData: {
        full_name: string;
        role: AccountType;
        profession?: string;
        university?: string;
      } = {
        full_name: fullName.trim(),
        role: accountType as AccountType,
      };

      if (accountType === "professional") {
        userData.profession = profession;
      } else if (accountType === "student") {
        userData.university = university.trim();
      }

      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${origin}/auth/callback`,
          data: userData,
          // Solo pasa el token si Turnstile está activo y fue completado.
          ...(captchaToken !== null ? { captchaToken } : {}),
        },
      });

      if (error) {
        setErrorType(classifyRegisterError(error.message));
        setState("error");
        // Turnstile invalida el token tras el primer uso; reseteamos el widget.
        turnstileRef.current?.reset();
        setCaptchaToken(null);
        return;
      }

      // Registro exitoso: esperamos confirmación por email.
      setState("pending_verification");
    } catch {
      setErrorType("unknown");
      setState("error");
      turnstileRef.current?.reset();
      setCaptchaToken(null);
    }
  }

  const fullNameId = "register-full-name";
  const emailId = "register-email";
  const passwordId = "register-password";
  const confirmPasswordId = "register-confirm-password";
  const accountTypeGroupId = "register-account-type";
  const professionId = "register-profession";
  const universityId = "register-university";
  const termsCheckboxId = "register-terms";

  // Estado post-registro: pedir al usuario que verifique su correo.
  if (state === "pending_verification") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-4 text-center"
      >
        <CheckCircle2
          aria-hidden="true"
          className="h-12 w-12 text-severity-none"
        />
        <h2 className="font-display text-lg font-semibold text-text">
          Revisá tu correo
        </h2>
        <p className="text-sm text-text-muted">
          Te enviamos un enlace de verificación a{" "}
          <span className="font-medium text-text">{email}</span>. Hacé clic en
          el enlace para activar tu cuenta.
        </p>
        <p className="text-xs text-text-muted">
          ¿No lo encontrás? Revisá la carpeta de spam.
        </p>
        <Link
          href="/login"
          className="mt-2 text-sm font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          Volver al login
        </Link>
      </div>
    );
  }

  const isLoading = state === "loading";

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
      aria-label="Formulario de registro"
      className="flex flex-col gap-5"
    >
      {/* Error de la API */}
      {state === "error" && errorType && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-3 text-sm text-text"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-severity-severe"
          />
          <span>{getErrorMessage(errorType)}</span>
        </div>
      )}

      {/* Nombre completo */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fullNameId} className="text-sm font-medium text-text">
          Nombre completo
        </label>
        <input
          id={fullNameId}
          type="text"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          onBlur={() =>
            setFieldErrors((prev) => ({
              ...prev,
              fullName: validateFullName(fullName),
            }))
          }
          required
          maxLength={MAX_FULL_NAME_LENGTH}
          autoComplete="name"
          aria-required="true"
          aria-invalid={fieldErrors.fullName !== null}
          aria-describedby={
            fieldErrors.fullName ? `${fullNameId}-error` : undefined
          }
          placeholder="Ej: Ana García"
          className={`min-h-[44px] w-full rounded-xl border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
            fieldErrors.fullName
              ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
              : "border-border focus-visible:border-primary focus-visible:ring-primary"
          }`}
        />
        {fieldErrors.fullName && (
          <p
            id={`${fullNameId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.fullName}
          </p>
        )}
      </div>

      {/* Email */}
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
          maxLength={MAX_EMAIL_LENGTH}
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
        {fieldErrors.email && (
          <p
            id={`${emailId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.email}
          </p>
        )}
      </div>

      {/* Contraseña */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={passwordId} className="text-sm font-medium text-text">
          Contraseña
        </label>
        {/* Input con botón de mostrar/ocultar contraseña. */}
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
                // Re-evalúa la confirmación si ya tenía valor (puede haber cambiado el match).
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
        {fieldErrors.password && (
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
        {/* Input con botón de mostrar/ocultar confirmación. */}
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
              showConfirmPassword
                ? "Ocultar contraseña"
                : "Mostrar contraseña"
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
        {fieldErrors.confirmPassword && (
          <p
            id={`${confirmPasswordId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.confirmPassword}
          </p>
        )}
      </div>

      {/* Toggle segmentado: Profesional / Estudiante */}
      <div
        className="flex flex-col gap-1.5"
        aria-describedby={
          fieldErrors.accountType ? `${accountTypeGroupId}-error` : undefined
        }
      >
        <span className="text-sm font-medium text-text" id={accountTypeGroupId}>
          Soy:
        </span>
        {/*
         * Grupo de botones tipo radio accesible. Cada botón comunica su estado
         * con aria-pressed y aria-checked para compatibilidad amplia con lectores
         * de pantalla. El rol radiogroup con aria-labelledby conecta la etiqueta.
         */}
        <div
          role="radiogroup"
          aria-labelledby={accountTypeGroupId}
          aria-required="true"
          className="grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={accountType === "professional"}
            onClick={() => handleAccountTypeChange("professional")}
            className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              accountType === "professional"
                ? "border-primary bg-primary/10 text-primary"
                : fieldErrors.accountType
                  ? "border-severity-severe bg-surface text-text-muted hover:border-severity-severe/60 hover:text-text"
                  : "border-border bg-surface text-text-muted hover:border-primary/50 hover:text-text"
            }`}
          >
            Profesional
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={accountType === "student"}
            onClick={() => handleAccountTypeChange("student")}
            className={`min-h-[44px] rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              accountType === "student"
                ? "border-primary bg-primary/10 text-primary"
                : fieldErrors.accountType
                  ? "border-severity-severe bg-surface text-text-muted hover:border-severity-severe/60 hover:text-text"
                  : "border-border bg-surface text-text-muted hover:border-primary/50 hover:text-text"
            }`}
          >
            Estudiante
          </button>
        </div>
        {fieldErrors.accountType && (
          <p
            id={`${accountTypeGroupId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.accountType}
          </p>
        )}
      </div>

      {/* Campo condicional: Profesión (solo si accountType === 'professional') */}
      {accountType === "professional" && (
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={professionId}
            className="text-sm font-medium text-text"
          >
            ¿Qué profesión?
          </label>
          <select
            id={professionId}
            value={profession}
            onChange={(e) => {
              setProfession(e.target.value);
              // Limpia el error al seleccionar una opción válida.
              if (e.target.value.length > 0) {
                setFieldErrors((prev) => ({ ...prev, profession: null }));
              }
            }}
            onBlur={() =>
              setFieldErrors((prev) => ({
                ...prev,
                profession: validateProfession(profession),
              }))
            }
            required
            aria-required="true"
            aria-invalid={fieldErrors.profession !== null}
            aria-describedby={
              fieldErrors.profession ? `${professionId}-error` : undefined
            }
            className={`min-h-[44px] w-full rounded-xl border bg-surface px-4 py-2.5 text-sm text-text focus:outline-none focus-visible:ring-2 ${
              fieldErrors.profession
                ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
                : "border-border focus-visible:border-primary focus-visible:ring-primary"
            } ${profession === "" ? "text-text-muted" : "text-text"}`}
          >
            <option value="" disabled className="text-text-muted">
              Seleccioná tu profesión
            </option>
            {PROFESSION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="text-text">
                {opt.label}
              </option>
            ))}
          </select>
          {fieldErrors.profession && (
            <p
              id={`${professionId}-error`}
              role="alert"
              className="text-xs text-severity-severe"
            >
              {fieldErrors.profession}
            </p>
          )}
        </div>
      )}

      {/* Campo condicional: Universidad (solo si accountType === 'student') */}
      {accountType === "student" && (
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={universityId}
            className="text-sm font-medium text-text"
          >
            ¿En qué universidad estudias?
          </label>
          <input
            id={universityId}
            type="text"
            value={university}
            onChange={(e) => setUniversity(e.target.value)}
            onBlur={() =>
              setFieldErrors((prev) => ({
                ...prev,
                university: validateUniversity(university),
              }))
            }
            required
            maxLength={MAX_UNIVERSITY_LENGTH}
            autoComplete="organization"
            aria-required="true"
            aria-invalid={fieldErrors.university !== null}
            aria-describedby={
              fieldErrors.university ? `${universityId}-error` : undefined
            }
            placeholder="Ej: Universidad Nacional Mayor de San Marcos"
            className={`min-h-[44px] w-full rounded-xl border bg-surface px-4 py-2.5 text-sm text-text placeholder:text-text-muted focus:outline-none focus-visible:ring-2 ${
              fieldErrors.university
                ? "border-severity-severe focus-visible:border-severity-severe focus-visible:ring-severity-severe"
                : "border-border focus-visible:border-primary focus-visible:ring-primary"
            }`}
          />
          {fieldErrors.university && (
            <p
              id={`${universityId}-error`}
              role="alert"
              className="text-xs text-severity-severe"
            >
              {fieldErrors.university}
            </p>
          )}
        </div>
      )}

      {/* Aceptación de Términos y Política de Privacidad */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-3">
          <input
            id={termsCheckboxId}
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => {
              setTermsAccepted(e.target.checked);
              // Limpia el error al marcar.
              if (e.target.checked) {
                setFieldErrors((prev) => ({ ...prev, terms: null }));
              }
            }}
            required
            aria-required="true"
            aria-invalid={fieldErrors.terms !== null}
            aria-describedby={
              fieldErrors.terms ? `${termsCheckboxId}-error` : undefined
            }
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <label htmlFor={termsCheckboxId} className="cursor-pointer text-sm text-text-muted">
            He leído y acepto los{" "}
            <Link
              href="/terminos"
              className="text-primary underline hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
            >
              Términos y Condiciones
            </Link>
            {" "}y la{" "}
            <Link
              href="/privacidad"
              className="text-primary underline hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
            >
              Política de Privacidad
            </Link>
            , incluido el uso aceptable de la plataforma.
          </label>
        </div>
        {fieldErrors.terms && (
          <p
            id={`${termsCheckboxId}-error`}
            role="alert"
            className="text-xs text-severity-severe"
          >
            {fieldErrors.terms}
          </p>
        )}
        {/* Micro-nota de uso aceptable */}
        <p className="text-xs text-text-muted">
          Tu acceso es personal e intransferible. El uso automatizado, la extracción masiva de datos o compartir credenciales pueden derivar en la suspensión de tu cuenta.
        </p>
      </div>

      {/* Widget de CAPTCHA Turnstile (solo se renderiza si NEXT_PUBLIC_TURNSTILE_SITE_KEY está configurada) */}
      <TurnstileWidget
        ref={turnstileRef}
        onVerify={(token) => {
          setCaptchaToken(token);
          // Limpia el error de captcha en cuanto el usuario verifica.
          if (token) setCaptchaError(null);
        }}
      />
      {captchaError && (
        <p
          role="alert"
          aria-live="assertive"
          className="text-xs text-severity-severe"
        >
          {captchaError}
        </p>
      )}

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
        {isLoading ? "Creando cuenta…" : "Empezar prueba gratuita"}
      </button>

      {/* Enlace a login */}
      <p className="text-center text-sm text-text-muted">
        ¿Ya tenés cuenta?{" "}
        <Link
          href="/login"
          className="font-medium text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:rounded"
        >
          Iniciá sesión
        </Link>
      </p>
    </form>
  );
}
