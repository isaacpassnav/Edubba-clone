/**
 * Splash de marca de Edubba — pantalla de transición/carga a pantalla completa.
 *
 * Acompaña los momentos clave de navegación con identidad consistente:
 *   - Al ingresar (login exitoso → entra a la app).
 *   - Al cerrar sesión (logout → vuelve al login).
 *   - Como `loading` de rutas protegidas (Next App Router).
 *
 * El wordmark "Edubba" hace un zoom suave de acercar/alejar ("respira") sobre un
 * halo que pulsa. Respeta `prefers-reduced-motion` (queda estático) vía la
 * variante `motion-safe:` de Tailwind y el refuerzo en globals.css.
 *
 * Accesibilidad: `role="status"` + `aria-live="polite"` para que los lectores
 * de pantalla anuncien el estado de carga sin robar el foco.
 */

/** Props del splash de marca. */
interface BrandSplashProps {
  /** Texto de estado mostrado bajo el wordmark (p. ej. "Entrando…"). */
  label?: string;
}

/**
 * Pantalla de marca a pantalla completa con el wordmark Edubba animado.
 *
 * @param props etiqueta opcional de estado
 * @returns overlay de marca para transiciones y cargas
 */
export function BrandSplash({ label = "Cargando…" }: BrandSplashProps): JSX.Element {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-background"
    >
      {/* Wordmark + halo */}
      <div className="relative flex items-center justify-center">
        {/* Halo de fondo que pulsa (decorativo). */}
        <span
          aria-hidden="true"
          className="absolute h-32 w-32 rounded-full bg-primary/20 blur-2xl motion-safe:animate-brand-halo sm:h-40 sm:w-40"
        />
        {/* Wordmark que "respira" (zoom acercar/alejar). */}
        <span className="relative font-display text-5xl font-semibold tracking-tight text-text motion-safe:animate-brand-zoom sm:text-6xl">
          Edubba
        </span>
      </div>

      {/* Estado textual (visible) */}
      <span className="text-sm text-text-muted">{label}</span>
    </div>
  );
}
