"use client";

/**
 * Hook de fármacos recientes — historial local del usuario.
 *
 * Persiste en `localStorage` (clave `medex:recent-drugs`) una lista de fármacos
 * seleccionados: más reciente primero, deduplicada por `id` y acotada a 8
 * entradas. SSR-safe: nunca toca `window` durante el render del servidor;
 * la lectura inicial ocurre en `useEffect`, ya en el cliente.
 *
 * Expone `addRecent` (registra una selección) y `clearRecents` (vacía el
 * historial), ambos sincronizados con `localStorage` y con el estado de React.
 */

import { useCallback, useEffect, useState } from "react";

/** Clave de `localStorage` donde se persiste el historial. */
const STORAGE_KEY = "medex:recent-drugs";

/** Máximo de fármacos recientes que se conservan. */
const MAX_RECENTS = 8;

/** Entrada mínima de un fármaco reciente: lo justo para chip + navegación. */
export interface RecentDrug {
  /** Identificador del fármaco (clave de dedup y destino de la ficha). */
  id: string;
  /** Nombre genérico, usado como etiqueta del chip. */
  generic_name: string;
}

/** Retorno del hook `useRecentDrugs`. */
export interface UseRecentDrugsResult {
  /** Recientes en orden de uso (más reciente primero), máx. 8. */
  recents: RecentDrug[];
  /** Registra un fármaco como reciente (dedup por id, lo mueve al frente). */
  addRecent: (drug: RecentDrug) => void;
  /** Vacía por completo el historial (estado + `localStorage`). */
  clearRecents: () => void;
}

/**
 * Valida y normaliza un valor desconocido a una lista de `RecentDrug`.
 *
 * Filtra cualquier entrada que no tenga `id`/`generic_name` string, de modo que
 * datos corruptos o de versiones antiguas no rompan la UI.
 *
 * @param raw valor crudo parseado desde `localStorage`
 * @returns lista saneada de fármacos recientes (puede ser vacía)
 */
function parseRecents(raw: unknown): RecentDrug[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const valid: RecentDrug[] = [];
  for (const item of raw) {
    if (
      typeof item === "object" &&
      item !== null &&
      typeof (item as Record<string, unknown>).id === "string" &&
      typeof (item as Record<string, unknown>).generic_name === "string"
    ) {
      const entry = item as RecentDrug;
      valid.push({ id: entry.id, generic_name: entry.generic_name });
    }
  }
  return valid.slice(0, MAX_RECENTS);
}

/**
 * Lee y sanea el historial desde `localStorage`. Devuelve `[]` si no hay
 * `window` (SSR), si la clave no existe o si el JSON está corrupto.
 *
 * @returns lista de recientes persistida, o vacía
 */
function readStorage(): RecentDrug[] {
  // Guarda SSR: en el servidor no existe `window`/`localStorage`.
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    return parseRecents(JSON.parse(raw));
  } catch (error) {
    // JSON corrupto o acceso bloqueado (modo privado): degradamos a vacío.
    console.warn("[Edubba] No se pudo leer el historial de recientes:", error);
    return [];
  }
}

/**
 * Escribe el historial en `localStorage`, tolerando entornos sin acceso
 * (SSR, modo privado, cuota llena) sin propagar la excepción.
 *
 * @param recents lista a persistir
 */
function writeStorage(recents: RecentDrug[]): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(recents));
  } catch (error) {
    // Cuota o almacenamiento deshabilitado: el estado en memoria sigue válido.
    console.warn("[Edubba] No se pudo guardar el historial de recientes:", error);
  }
}

/**
 * Gestiona el historial de fármacos recientes del usuario.
 *
 * @returns lista de recientes y acciones para registrar/limpiar
 */
export function useRecentDrugs(): UseRecentDrugsResult {
  // Inicia vacío para coincidir con el HTML del servidor (evita hydration
  // mismatch); el historial real se carga en el primer efecto, ya en cliente.
  const [recents, setRecents] = useState<RecentDrug[]>([]);

  useEffect(() => {
    setRecents(readStorage());
  }, []);

  const addRecent = useCallback((drug: RecentDrug): void => {
    setRecents((prev) => {
      // Dedup por id: quitamos cualquier aparición previa y lo ponemos al frente.
      const withoutDup = prev.filter((item) => item.id !== drug.id);
      const next = [
        { id: drug.id, generic_name: drug.generic_name },
        ...withoutDup,
      ].slice(0, MAX_RECENTS);
      writeStorage(next);
      return next;
    });
  }, []);

  const clearRecents = useCallback((): void => {
    writeStorage([]);
    setRecents([]);
  }, []);

  return { recents, addRecent, clearRecents };
}
