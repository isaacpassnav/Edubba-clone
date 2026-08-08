/**
 * VaccineFichaView — secciones de la ficha de una vacuna.
 *
 * Renderiza cada sección como una tarjeta de monografía (`MonographSection`),
 * con el MISMO diseño y dimensiones que la ficha de medicamentos: superficies
 * "Clinical Minimal", secciones siempre visibles (sin colapsar), interlineado
 * holgado y tipografía consistente. Así la ficha de vacuna se ve como la de fármaco.
 *
 * El cuerpo de cada sección se renderiza según su `kind`:
 *   - "text"     → párrafo con saltos de línea respetados.
 *   - "list"     → lista con viñetas (mismo estilo que las contraindicaciones de fármacos).
 *   - "variants" → tabla compacta con columnas (ej. Pediátrica / Adulto) y filas etiquetadas.
 *
 * Si `section.flag` no es null, muestra una nota ámbar (dato por verificar / alerta).
 *
 * Es un Server Component (sin estado): la ficha es contenido de referencia estático.
 */

import { AlertTriangle } from "lucide-react";
import type {
  VaccineFichaSection,
  VaccineFichaSectionBody,
} from "@medex/types";
import { MonographSection } from "@/components/drug/MonographSection";

/** Props del componente de secciones de la ficha. */
interface VaccineFichaViewProps {
  /** Secciones ordenadas de la ficha de la vacuna. */
  sections: VaccineFichaSection[];
}

/**
 * Tono visual de una sección: "caution" resalta advertencias (contraindicaciones,
 * efectos post-vacunales) con marcadores ámbar, como en la ficha de fármacos;
 * "default" usa el acento primario.
 */
type SectionTone = "default" | "caution";

/**
 * Claves de sección que se tratan como ADVERTENCIA (marcadores ámbar).
 * Contraindicaciones y efectos post-vacunales son datos de precaución clínica.
 */
const CAUTION_KEYS = new Set<string>([
  "contraindicaciones",
  "efectos_post_vacunales",
]);

/**
 * Lista con viñetas reutilizable (para cuerpos `list` y textos de 2+ párrafos).
 * El color del marcador depende del `tone` de la sección.
 *
 * @param items ítems a listar
 * @param tone tono visual (default | caution)
 * @returns la lista con viñetas
 */
function BulletList({
  items,
  tone,
}: {
  items: string[];
  tone: SectionTone;
}): JSX.Element {
  const dotClass =
    tone === "caution" ? "bg-severity-mild" : "bg-primary/60";
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        // Índice como key: los ítems son texto plano sin id propio.
        // eslint-disable-next-line react/no-array-index-key
        <li key={index} className="flex gap-2 text-sm text-text">
          <span
            aria-hidden="true"
            className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
          />
          <span className="leading-relaxed text-text-muted">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Renderiza el cuerpo de una sección según su `kind`.
 *
 * - `text`: si tiene 2 o más párrafos (separados por saltos de línea) se muestra
 *   como lista con viñetas; un solo párrafo se muestra como texto corrido.
 * - `list`: viñetas (marcador ámbar si la sección es de advertencia).
 * - `variants`: tabla compacta por columnas (ej. Pediátrica / Adulto).
 *
 * @param body cuerpo discriminado por kind
 * @param tone tono visual de la sección (default | caution)
 * @returns el elemento correspondiente al tipo de cuerpo
 */
function SectionBodyRenderer({
  body,
  tone,
}: {
  body: VaccineFichaSectionBody;
  tone: SectionTone;
}): JSX.Element {
  if (body.kind === "text") {
    // Párrafos = fragmentos separados por saltos de línea (uno o más).
    const paragraphs = body.text
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    // 2+ párrafos → viñetas (más escaneable); 1 párrafo → texto corrido.
    if (paragraphs.length >= 2) {
      return <BulletList items={paragraphs} tone={tone} />;
    }
    return (
      <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">
        {body.text}
      </p>
    );
  }

  if (body.kind === "list") {
    return <BulletList items={body.items} tone={tone} />;
  }

  // kind === "variants" — tabla compacta responsive (ej. Pediátrica / Adulto).
  const hasRowLabels = body.rows.some((row) => row.label !== null);
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table
        className="w-full border-collapse text-sm"
        aria-label="Variantes de la sección"
      >
        <thead>
          <tr className="border-b border-border bg-surface-elevated">
            {hasRowLabels && (
              <th
                scope="col"
                className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-text-muted"
              />
            )}
            {body.columns.map((col) => (
              <th
                key={col}
                scope="col"
                className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-text-muted"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {body.rows.map((row, rowIndex) => (
            // eslint-disable-next-line react/no-array-index-key
            <tr key={rowIndex}>
              {row.label !== null && (
                <th
                  scope="row"
                  className="px-3 py-2 text-left align-top text-xs font-semibold text-text"
                >
                  {row.label}
                </th>
              )}
              {row.values.map((value, colIndex) => (
                // eslint-disable-next-line react/no-array-index-key
                <td
                  key={colIndex}
                  className="px-3 py-2 align-top text-sm leading-relaxed text-text-muted"
                >
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Nota ámbar de sección (dato por verificar contra el manual / alerta clínica).
 *
 * @param flag texto de la nota
 * @returns el aviso ámbar
 */
function SectionFlag({ flag }: { flag: string }): JSX.Element {
  return (
    <p
      role="note"
      className="mb-3 inline-flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-600 dark:text-amber-400"
    >
      <AlertTriangle aria-hidden={true} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{flag}</span>
    </p>
  );
}

/**
 * Renderiza las secciones de la ficha de la vacuna como tarjetas de monografía,
 * con el mismo diseño que la ficha de medicamentos.
 *
 * @param props secciones ordenadas de la ficha
 * @returns las tarjetas de sección, o un aviso si no hay secciones
 */
export function VaccineFichaView({
  sections,
}: VaccineFichaViewProps): JSX.Element {
  if (sections.length === 0) {
    return (
      <p role="status" className="mt-8 text-sm text-text-muted">
        Esta ficha no tiene secciones disponibles todavía.
      </p>
    );
  }

  return (
    <div className="mt-8 space-y-6">
      {sections.map((section) => {
        const hasFlag =
          section.flag !== null &&
          section.flag !== undefined &&
          section.flag.trim().length > 0;
        // Secciones de advertencia (contraindicaciones, efectos post-vacunales)
        // usan marcadores ámbar, como las contraindicaciones de la ficha de fármaco.
        const tone: SectionTone = CAUTION_KEYS.has(section.key)
          ? "caution"
          : "default";
        return (
          <MonographSection key={section.key} title={section.label}>
            {hasFlag && <SectionFlag flag={section.flag ?? ""} />}
            <SectionBodyRenderer body={section.body} tone={tone} />
          </MonographSection>
        );
      })}
    </div>
  );
}
