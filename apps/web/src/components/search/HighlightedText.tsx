/**
 * Resalta las apariciones de un término dentro de un texto.
 *
 * Usado por el autocompletado para destacar la coincidencia. La comparación es
 * tolerante a tildes y mayúsculas; el resaltado conserva el texto original.
 */

/** Props de `HighlightedText`. */
export interface HighlightedTextProps {
  /** Texto completo a renderizar. */
  text: string;
  /** Término a resaltar dentro del texto. */
  query: string;
}

/** Normaliza para comparar (minúsculas, sin diacríticos). */
function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/**
 * Renderiza `text` resaltando la primera coincidencia (case/acento-insensible)
 * de `query`. Si no hay coincidencia, devuelve el texto tal cual.
 *
 * @param props texto y término de búsqueda
 * @returns fragmento con la coincidencia envuelta en <mark>
 */
export function HighlightedText({
  text,
  query,
}: HighlightedTextProps): JSX.Element {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return <>{text}</>;
  }

  const normalizedText = normalize(text);
  const normalizedQuery = normalize(trimmed);
  const start = normalizedText.indexOf(normalizedQuery);

  // Sin coincidencia (p. ej. casó por una marca, no por este campo).
  if (start === -1) {
    return <>{text}</>;
  }

  const end = start + normalizedQuery.length;
  const before = text.slice(0, start);
  const match = text.slice(start, end);
  const after = text.slice(end);

  return (
    <>
      {before}
      <mark className="bg-transparent font-semibold text-primary">{match}</mark>
      {after}
    </>
  );
}
