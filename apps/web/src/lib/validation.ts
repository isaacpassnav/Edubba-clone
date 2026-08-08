/**
 * Utilidades de validación de formularios (client-side) y helpers de seguridad.
 *
 * Validación ligera y accesible para los formularios de autenticación. NO
 * reemplaza la validación del backend/Supabase; solo da feedback inmediato al
 * usuario antes de enviar. Los mensajes están en español (UI), las funciones en
 * inglés (convención de código).
 *
 * También exporta `safeRelativePath`, helper de seguridad anti open-redirect
 * compartido entre el callback de auth y el formulario de login.
 */

/**
 * Sanitiza un parámetro `?next=` devolviendo una ruta relativa segura.
 *
 * Protege contra ataques de open-redirect donde un atacante pasa valores como
 * `//evil.com` o `/\evil.com` que `startsWith("/")` acepta pero que los
 * navegadores resuelven como URL absolutas al dominio externo.
 *
 * La regex `/^\/(?![/\\])/` exige que la ruta:
 *   - Empiece con exactamente una `/`.
 *   - NO sea seguida por otro `/` (protocol-relative: `//evil.com`).
 *   - NO sea seguida por `\` (bypass IE/Edge: `/\evil.com`).
 *
 * @param path   valor crudo del parámetro `next` (puede ser null)
 * @param fallback ruta de retorno cuando `path` no es seguro (default: `"/app"`)
 * @returns ruta relativa segura o el fallback
 */
export function safeRelativePath(
  path: string | null,
  fallback = "/app",
): string {
  return path !== null && /^\/(?![/\\])/.test(path) ? path : fallback;
}

/** Longitud mínima de contraseña aceptada por Supabase Auth por defecto. */
export const MIN_PASSWORD_LENGTH = 8;

/** Longitud mínima razonable para un nombre completo. */
export const MIN_FULL_NAME_LENGTH = 2;

/** Longitud máxima de un nombre completo (límite de DB/anti-payload). */
export const MAX_FULL_NAME_LENGTH = 50;

/** Longitud máxima de un email (RFC 5321: 254 caracteres). */
export const MAX_EMAIL_LENGTH = 254;

/** Longitud máxima del nombre de universidad. */
export const MAX_UNIVERSITY_LENGTH = 100;

/**
 * Caracteres permitidos en un nombre completo: letras Unicode (incluye tildes y
 * ñ), espacios y los signos típicos de nombres (punto, apóstrofo, guion).
 * NO permite dígitos, `@` ni otros símbolos — recibe datos limpios y evita
 * inyección de payloads raros.
 */
const FULL_NAME_REGEX = /^[\p{L}\s.'-]+$/u;

/**
 * Expresión regular pragmática para validar el formato de un email.
 *
 * No pretende cubrir el RFC 5322 completo (imposible/contraproducente en un
 * regex); valida la forma `local@dominio.tld` que cubre el 99% de los casos
 * reales y descarta entradas obviamente inválidas.
 */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Indica si un email tiene un formato válido.
 *
 * @param email valor crudo del input (se le aplica trim internamente)
 * @returns `true` si el formato es válido
 */
export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

/**
 * Valida el campo de email y devuelve el mensaje de error, o `null` si es válido.
 *
 * @param email valor del input
 * @returns mensaje de error en español o `null`
 */
export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (trimmed.length === 0) {
    return "Ingresá tu correo electrónico.";
  }
  if (trimmed.length > MAX_EMAIL_LENGTH) {
    return `El correo no puede superar los ${MAX_EMAIL_LENGTH} caracteres.`;
  }
  if (!isValidEmail(trimmed)) {
    return "El correo no tiene un formato válido.";
  }
  return null;
}

/**
 * Valida una contraseña en el contexto de inicio de sesión (solo no vacía).
 *
 * @param password valor del input
 * @returns mensaje de error en español o `null`
 */
export function validateLoginPassword(password: string): string | null {
  if (password.length === 0) {
    return "Ingresá tu contraseña.";
  }
  return null;
}

/**
 * Valida una contraseña en el contexto de registro (longitud mínima).
 *
 * @param password valor del input
 * @returns mensaje de error en español o `null`
 */
export function validateNewPassword(password: string): string | null {
  if (password.length === 0) {
    return "Creá una contraseña.";
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  return null;
}

/**
 * Valida que la confirmación de contraseña coincida con la original.
 *
 * @param password contraseña original
 * @param confirm valor de la confirmación
 * @returns mensaje de error en español o `null`
 */
export function validateConfirmPassword(
  password: string,
  confirm: string,
): string | null {
  if (confirm.length === 0) {
    return "Repetí tu contraseña.";
  }
  if (password !== confirm) {
    return "Las contraseñas no coinciden.";
  }
  return null;
}

/**
 * Valida el nombre completo (no vacío, longitud mínima).
 *
 * @param fullName valor del input
 * @returns mensaje de error en español o `null`
 */
export function validateFullName(fullName: string): string | null {
  const trimmed = fullName.trim();
  if (trimmed.length === 0) {
    return "Ingresá tu nombre completo.";
  }
  if (trimmed.length < MIN_FULL_NAME_LENGTH) {
    return "El nombre es demasiado corto.";
  }
  if (trimmed.length > MAX_FULL_NAME_LENGTH) {
    return `El nombre no puede superar los ${MAX_FULL_NAME_LENGTH} caracteres.`;
  }
  if (!FULL_NAME_REGEX.test(trimmed)) {
    return "El nombre solo puede contener letras y espacios (sin números ni símbolos).";
  }
  return null;
}

/** Tipo de cuenta permitido en el registro. */
export type AccountType = "professional" | "student";

/** Profesiones válidas para usuarios profesionales. */
export const VALID_PROFESSIONS = [
  "nurse",
  "physician",
  "pharmacist",
  "psychologist",
  "other",
] as const;

/** Longitud mínima aceptada para el nombre de universidad. */
export const MIN_UNIVERSITY_LENGTH = 2;

/**
 * Valida que el tipo de cuenta haya sido seleccionado (profesional o estudiante).
 *
 * @param value valor del toggle (puede ser null si el usuario no eligió)
 * @returns mensaje de error en español o `null`
 */
export function validateAccountType(
  value: AccountType | null,
): string | null {
  if (value === null) {
    return "Seleccioná si sos profesional o estudiante.";
  }
  return null;
}

/**
 * Valida la profesión seleccionada para usuarios de tipo profesional.
 * Solo debe llamarse cuando `accountType === 'professional'`.
 *
 * @param value valor del select de profesión
 * @returns mensaje de error en español o `null`
 */
export function validateProfession(value: string): string | null {
  if (value.length === 0) {
    return "Seleccioná tu profesión.";
  }
  if (
    !(VALID_PROFESSIONS as readonly string[]).includes(value)
  ) {
    return "Profesión no válida.";
  }
  return null;
}

/**
 * Valida el nombre de la universidad para usuarios de tipo estudiante.
 * Solo debe llamarse cuando `accountType === 'student'`.
 *
 * @param value valor del input de universidad
 * @returns mensaje de error en español o `null`
 */
export function validateUniversity(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return "Ingresá el nombre de tu universidad.";
  }
  if (trimmed.length < MIN_UNIVERSITY_LENGTH) {
    return "El nombre de la universidad es demasiado corto.";
  }
  if (trimmed.length > MAX_UNIVERSITY_LENGTH) {
    return `La universidad no puede superar los ${MAX_UNIVERSITY_LENGTH} caracteres.`;
  }
  return null;
}
