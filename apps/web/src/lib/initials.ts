/**
 * Deriva las iniciales del usuario para el avatar (sin foto).
 *
 * Regla: primera letra del nombre + primera letra del apellido
 * (p. ej. "Isaac Pasapera" → "IP"). Es dinámico: se calcula siempre desde el
 * `full_name` actual, así que cambia al actualizar el perfil.
 *
 * @param fullName nombre completo del usuario (puede ser null)
 * @param email email de respaldo cuando no hay nombre
 * @returns 1 o 2 iniciales en mayúscula (p. ej. "IP", "I", "U")
 */
export function getInitials(fullName: string | null, email = ""): string {
  const name = (fullName ?? "").trim();
  if (name.length > 0) {
    const parts = name.split(/\s+/).filter((p) => p.length > 0);
    const first = parts[0]?.charAt(0) ?? "";
    // Si hay más de una palabra, usar la primera del último término (apellido).
    const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
    const initials = `${first}${last}`.toUpperCase();
    if (initials.length > 0) {
      return initials;
    }
  }
  // Respaldo: primera letra del email, o "U" de usuario.
  return (email.trim().charAt(0) || "U").toUpperCase();
}
