import { BrandSplash } from "@/components/layout/BrandSplash";

/**
 * Estado de carga de la ruta `/app` (Next App Router).
 *
 * Se muestra mientras el segmento de la app se resuelve en el servidor (p. ej.
 * justo después del login, o al navegar a la app). Reutiliza el splash de marca
 * para mantener una espera con identidad consistente.
 *
 * @returns el splash de marca como fallback de carga
 */
export default function AppLoading(): JSX.Element {
  return <BrandSplash label="Cargando…" />;
}
