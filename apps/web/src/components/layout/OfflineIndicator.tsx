"use client";

import { useEffect, useState } from "react";

/**
 * Indicador de estado de conexión REAL de la PWA.
 *
 * Refleja `navigator.onLine` y escucha los eventos `online` / `offline` del
 * navegador para actualizarse en vivo:
 *   - Verde  → "en línea" (datos frescos desde la API).
 *   - Ámbar  → "sin conexión" (se sirven datos desde el cache del service worker).
 *
 * SSR-safe: el servidor y el PRIMER render del cliente NO leen `navigator`
 * (no existe en el server). Usamos un flag `mounted` que pasa a `true` dentro
 * de `useEffect`; hasta entonces se renderiza el estado neutro "en línea". Así
 * el HTML del servidor coincide con el primer render del cliente y se evita el
 * error de hidratación de React. Solo tras montar leemos el estado real.
 */

/** Props de `OfflineIndicator`. */
interface OfflineIndicatorProps {
  /**
   * Presentación:
   *   - `"badge"` (default): pastilla con borde, para barras superiores.
   *   - `"inline"`: punto + texto compacto, para ir junto al badge de plan.
   */
  variant?: "badge" | "inline";
}

/**
 * Badge accesible del estado de conexión.
 *
 * @param props variante de presentación (badge | row)
 * @returns indicador con punto de color y etiqueta ARIA según conexión
 */
export function OfflineIndicator({
  variant = "badge",
}: OfflineIndicatorProps = {}): JSX.Element {
  // `mounted` evita mismatch de hidratación: en server y primer render del
  // cliente vale `false`, por lo que mostramos un estado neutro (en línea).
  const [mounted, setMounted] = useState<boolean>(false);
  const [online, setOnline] = useState<boolean>(true);

  useEffect(() => {
    // Ya estamos en el cliente: podemos consultar navigator de forma segura.
    setMounted(true);
    setOnline(navigator.onLine);

    /** Marca el estado como conectado al recuperar la red. */
    const handleOnline = (): void => setOnline(true);
    /** Marca el estado como sin conexión al perder la red. */
    const handleOffline = (): void => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Antes de montar, asumimos "en línea" (estado neutro) para que coincida con
  // el render del servidor; después reflejamos el valor real.
  const isOnline = !mounted || online;

  const label = isOnline
    ? "Estado de conexión: en línea (datos actualizados)"
    : "Estado de conexión: sin conexión (datos en cache)";

  const dot = (
    <span
      aria-hidden="true"
      className={`h-2 w-2 shrink-0 rounded-full ${
        isOnline ? "bg-severity-none" : "bg-severity-mild"
      }`}
    />
  );

  // Variante inline: punto + texto compacto, para ir junto al badge de plan.
  if (variant === "inline") {
    return (
      <span
        role="status"
        aria-live="polite"
        aria-label={label}
        className="inline-flex items-center gap-1 text-xs font-medium text-text-muted"
      >
        {dot}
        {isOnline ? "En línea" : "Sin conexión"}
      </span>
    );
  }

  // Variante badge (default): pastilla con borde para barras superiores.
  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={label}
      className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-muted"
    >
      {dot}
      {isOnline ? "en línea" : "sin conexión"}
    </span>
  );
}
