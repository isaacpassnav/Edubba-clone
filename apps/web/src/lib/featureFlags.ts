/**
 * Banderas de funcionalidad de la web, evaluadas en build-time.
 *
 * Centraliza interruptores de producto que no dependen de datos del usuario.
 * Al ser constantes, funcionan tanto en Server como en Client Components y el
 * bundler puede eliminar el código muerto de las ramas desactivadas.
 */

/**
 * Habilita el auto-registro público (`/registro` + CTAs "Probar gratis").
 *
 * Mientras esté en `false` la app está en BETA CERRADA: solo el equipo crea
 * cuentas (desde el panel de Supabase). La página `/registro` redirige a
 * `/login` y los CTAs de conversión apuntan a iniciar sesión, de modo que no
 * existe ningún punto de auto-registro visible.
 *
 * IMPORTANTE: esta bandera es solo la barrera de UX. La barrera REAL de
 * seguridad es desactivar "Allow new users to sign up" en Supabase
 * (Authentication → Sign In / Providers), porque el registro llama directo a
 * `supabase.auth.signUp` desde el cliente. Cambiar a `true` cuando se abra el
 * signup público (y reactivar el toggle en Supabase).
 */
export const SIGNUP_ENABLED = false;

/** Destino de los CTA de conversión: registro si el signup está abierto; si no, login. */
export const SIGNUP_CTA_HREF: "/registro" | "/login" = SIGNUP_ENABLED
  ? "/registro"
  : "/login";
