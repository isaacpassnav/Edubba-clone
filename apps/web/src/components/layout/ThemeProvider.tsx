"use client";

/**
 * ThemeProvider — proveedor de tema claro/oscuro para la app Edubba.
 *
 * Responsabilidades:
 *   - Lee la preferencia almacenada en localStorage (`medex-theme`: "dark" | "light").
 *   - Default: "dark" (modo oscuro para clínicas con luz baja).
 *   - Aplica/quita la clase `dark` en <html> en sincronía con el estado.
 *   - Expone `theme` y `setTheme` vía `useTheme()`.
 *
 * El FOUC (flash of unstyled content) se evita con el script inline en layout.tsx
 * que aplica la clase `dark` ANTES del primer paint, antes de que este provider
 * se monte y pueda hacerlo vía React.
 *
 * Solo soporta "dark" | "light" — sin opción "system" (simplicidad clínica).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

/** Los dos temas soportados. */
export type Theme = "dark" | "light";

/** Clave de localStorage para persistir la preferencia. */
const STORAGE_KEY = "medex-theme";

/** Forma del contexto expuesto por ThemeProvider. */
interface ThemeContextValue {
  /** Tema activo actualmente. */
  theme: Theme;
  /**
   * Cambia el tema y persiste la preferencia en localStorage.
   *
   * @param next nuevo tema a aplicar
   */
  setTheme: (next: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Hook para consumir el contexto de tema.
 *
 * @returns el valor de tema y la función para cambiarlo
 * @throws si se usa fuera de `ThemeProvider`
 */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme debe usarse dentro de <ThemeProvider>");
  }
  return ctx;
}

/** Props del proveedor de tema. */
interface ThemeProviderProps {
  children: ReactNode;
}

/**
 * Proveedor de tema claro/oscuro.
 *
 * Monta en `layout.tsx` envolviendo el contenido de la app.
 * Lee la preferencia inicial desde localStorage (o "dark" si no hay ninguna)
 * y aplica la clase `dark` en <html> en cada cambio.
 *
 * @param props contenido de la app
 * @returns el proveedor de contexto
 */
export function ThemeProvider({ children }: ThemeProviderProps): JSX.Element {
  // Inicializa desde localStorage; en SSR no hay window, se usa "dark" como fallback.
  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === "undefined") {
      return "dark";
    }
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "light" ? "light" : "dark";
  });

  // Aplica/quita la clase `dark` en <html> y persiste en localStorage.
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  /** Cambia el tema activo. */
  const setTheme = useCallback((next: Theme): void => {
    setThemeState(next);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
