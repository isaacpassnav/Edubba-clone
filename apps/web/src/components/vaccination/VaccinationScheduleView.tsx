"use client";

/**
 * VaccinationScheduleView — componente cliente del Calendario de Vacunación.
 *
 * Recibe los datos precargados desde el Server Component padre y los renderiza
 * con un **selector de grupo** (segmented control en desktop, <select> en móvil)
 * más **items colapsables por vacuna** dentro del panel del grupo seleccionado.
 *
 * Navegación de grupo:
 *   - Desktop: chips (role=tablist / role=tab) con los 7 cursos de vida.
 *     Teclado: flechas ← → para moverse entre chips, Tab para ir al panel.
 *   - Móvil: <select> nativo. Al cambiar de grupo, todos los items se colapsan.
 *   - Default: "Niña y niño" (child). Si no tiene entradas, primer grupo disponible.
 *
 * Contenido del panel — items disclosure por vacuna:
 *   - Los sub-grupos (por age_label / target_group) actúan como secciones.
 *   - Cada vacuna es un item colapsable (WAI-ARIA Disclosure Pattern):
 *     · Colapsado: nombre de la vacuna (prominente, wrap libre) + resumen
 *       age_label · dose_label + badges inline.
 *     · Expandido: Vía / Volumen / Intervalo en dl compacto + Observaciones
 *       a ancho completo (interlineado holgado) + Fuente si es externa.
 *   - Default: todos los items COLAPSADOS al cargar y al cambiar de grupo.
 *
 * Accesibilidad:
 *   - Selector desktop: role=tablist + role=tab, aria-selected, roving tabIndex.
 *   - Panel: role=tabpanel, aria-labelledby, tabIndex=0.
 *   - Sub-grupos: <h3> semántico dentro del panel.
 *   - Items disclosure: button con aria-expanded + aria-controls; panel con
 *     role=region + aria-labelledby; hidden cuando colapsado.
 *   - Badges: role=note, aria-label descriptivo (no dependen solo del color).
 *   - Estado vacío: role=status.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, FileText, Info, Syringe } from "lucide-react";
import type {
  VaccinationScheduleGroup,
  VaccineLifeCourse,
  VaccineScheduleEntry,
} from "@medex/types";

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Props del componente raíz de la vista. */
interface VaccinationScheduleViewProps {
  /** Grupos del calendario recibidos de la API, en orden canónico. */
  schedule: VaccinationScheduleGroup[];
  /**
   * Conjunto de `vaccine_key` con ficha de vacuna publicada en /vacunas.
   * Si la clave de una entrada está en este Set, el nombre en el calendario
   * enlaza a `/vacunas/[key]?from=calendario` (ficha de vacuna) en lugar de
   * a `/medicamento/[drug_id]` (ficha de fármaco).
   */
  fichaKeys: Set<string>;
  /**
   * vaccine_key de la vacuna que debe recibir el foco al montar.
   * Proviene del query param `?vaccine=` del deep-link desde la ficha de
   * vacuna o desde la sección de calendario de la ficha de fármaco.
   * Si se provee, el componente selecciona el grupo correcto, expande el item
   * y hace scroll hasta él. Si no existe en el calendario, no hace nada.
   * Undefined = comportamiento normal (sin foco inicial).
   */
  focusVaccineKey?: string;
}

/** Sub-grupo de entradas dentro de un ciclo de vida. */
interface VaccineSubGroup {
  /** Etiqueta legible del sub-grupo (ej. "2 meses", "Gestante"). */
  label: string;
  /** Entradas de este sub-grupo, en el orden recibido de la API. */
  entries: VaccineScheduleEntry[];
}

// ---------------------------------------------------------------------------
// Etiquetas cortas para los chips / dropdown del selector de grupo
// ---------------------------------------------------------------------------

/**
 * Etiquetas cortas por ciclo de vida.
 * Más compactas que las de la API (usadas como encabezado del panel).
 */
const TAB_LABELS: Readonly<Record<VaccineLifeCourse, string>> = {
  prenatal: "Gestante",
  child: "Niña y niño",
  adolescent: "Adolescente",
  young_adult: "Joven",
  adult: "Adulto",
  older_adult: "Adulto mayor",
  special_risk: "Casos especiales",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Agrupa las entradas de un ciclo de vida por su etiqueta de sub-grupo.
 *
 * - `special_risk`: agrupa por `target_group`, con fallback a `age_label`.
 * - Todos los demás ciclos: agrupa por `age_label`.
 *
 * El orden de los sub-grupos respeta la primera aparición en el array.
 *
 * @param group grupo del calendario de vacunación
 * @returns sub-grupos con sus entradas
 */
function getSubGroups(group: VaccinationScheduleGroup): VaccineSubGroup[] {
  const isSpecialRisk = group.group === "special_risk";
  const groupMap = new Map<string, VaccineScheduleEntry[]>();

  for (const entry of group.entries) {
    const key = isSpecialRisk
      ? (entry.target_group ?? entry.age_label)
      : entry.age_label;

    const existing = groupMap.get(key);
    if (existing !== undefined) {
      existing.push(entry);
    } else {
      groupMap.set(key, [entry]);
    }
  }

  return Array.from(groupMap.entries()).map(([label, entries]) => ({
    label,
    entries,
  }));
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

/**
 * Badge ámbar para vacunas curadas desde fuentes externas a la NTS 246.
 *
 * @param sourceRef referencia de la fuente externa
 * @returns badge con icono y texto "Fuente ext."
 */
function ExternalSourceBadge({ sourceRef }: { sourceRef: string }): JSX.Element {
  const description = `Información curada de fuente externa (no incluida en la NTS 246). Verificar con la norma vigente del MINSA. Fuente: ${sourceRef}`;
  return (
    <span
      role="note"
      aria-label={description}
      title={description}
      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
    >
      <AlertTriangle aria-hidden={true} className="h-3 w-3 shrink-0" />
      <span>Fuente ext.</span>
    </span>
  );
}

/**
 * Badge para vacunas condicionales a criterio clínico o epidemiológico.
 *
 * @returns badge "Condicional"
 */
function ConditionalBadge(): JSX.Element {
  return (
    <span
      role="note"
      aria-label="Vacuna condicional: aplica solo bajo criterio clínico o epidemiológico específico (ej. zona de brote o riesgo)"
      title="Condicional: aplica solo bajo criterio clínico o epidemiológico (ej. zona de brote)"
      className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary"
    >
      <Info aria-hidden={true} className="h-3 w-3 shrink-0" />
      <span>Condicional</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Item colapsable por vacuna (Disclosure Pattern)
// ---------------------------------------------------------------------------

/** Props del item de disclosure de una vacuna. */
interface VaccineDisclosureItemProps {
  /** Entrada del calendario de vacunación. */
  entry: VaccineScheduleEntry;
  /** Si el panel de detalle está expandido. */
  isExpanded: boolean;
  /** Callback para alternar el estado de expansión. */
  onToggle: (id: string) => void;
  /**
   * Conjunto de `vaccine_key` con ficha de vacuna publicada.
   * Determina si el nombre enlaza a la ficha de vacuna o a la de fármaco.
   */
  fichaKeys: Set<string>;
}

/**
 * Item colapsable para una entrada del calendario de vacunación.
 *
 * WAI-ARIA Disclosure Pattern:
 *   - Botón con aria-expanded y aria-controls.
 *   - Panel con role=region, aria-labelledby e hidden cuando colapsado.
 *
 * Estado colapsado:
 *   - Nombre de la vacuna (prominente, enlace si drug_id existe, wrap libre).
 *   - Resumen en línea: age_label · dose_label.
 *   - Badges de alerta (fuente ext. / condicional).
 *   - Chevron indicador de estado.
 *
 * Estado expandido:
 *   - Detalle: Vía / Volumen / Intervalo en dl compacto.
 *   - Observaciones a ancho completo con interlineado holgado.
 *   - Fuente (source_ref) si la vacuna es de origen externo.
 *
 * @param props entrada, estado de expansión y callback
 * @returns el item colapsable
 */
function VaccineDisclosureItem({
  entry,
  isExpanded,
  onToggle,
  fichaKeys,
}: VaccineDisclosureItemProps): JSX.Element {
  const triggerId = `vax-item-btn-${entry.id}`;
  const panelId = `vax-item-panel-${entry.id}`;

  const hasNotes = entry.notes !== null && entry.notes.trim().length > 0;
  const hasDetails =
    entry.route !== null ||
    entry.dose_volume !== null ||
    entry.interval !== null ||
    hasNotes;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      {/* Encabezado / botón disparador */}
      <button
        id={triggerId}
        type="button"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={() => {
          onToggle(entry.id);
        }}
        className={[
          "flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors",
          "hover:bg-surface-elevated",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
          isExpanded ? "bg-surface-elevated" : "",
        ].join(" ")}
      >
        {/* Contenido izquierdo: nombre + resumen */}
        <div className="min-w-0 flex-1 space-y-1">
          {/* Nombre de la vacuna: enlace prioritario a ficha de vacuna,
              fallback a ficha de fármaco si existe drug_id, o texto plano. */}
          <span className="block break-words font-semibold leading-snug text-text">
            {fichaKeys.has(entry.vaccine_key) ? (
              /*
               * Prioridad 1: la vacuna tiene ficha publicada en /vacunas.
               * El parámetro ?from=calendario permite que el botón "Volver"
               * de la ficha regrese al calendario.
               *
               * El Link está dentro del botón; se detiene la propagación para
               * que el clic en el enlace navegue sin disparar el toggle del panel.
               */
              <Link
                href={`/vacunas/${encodeURIComponent(entry.vaccine_key)}?from=calendario`}
                aria-label={`Ver ficha de vacuna de ${entry.vaccine_label}`}
                onClick={(e) => {
                  e.stopPropagation();
                }}
                className="text-primary underline-offset-2 hover:underline focus-visible:outline-none"
              >
                {entry.vaccine_label}
              </Link>
            ) : entry.drug_id !== null ? (
              /*
               * Prioridad 2: no hay ficha de vacuna, pero sí ficha de fármaco.
               * Fallback al comportamiento original.
               */
              <Link
                href={`/medicamento/${entry.drug_id}`}
                aria-label={`Ver ficha farmacológica de ${entry.vaccine_label}`}
                onClick={(e) => {
                  e.stopPropagation();
                }}
                className="text-primary underline-offset-2 hover:underline focus-visible:outline-none"
              >
                {entry.vaccine_label}
              </Link>
            ) : (
              // Sin ficha de vacuna ni de fármaco: texto plano.
              entry.vaccine_label
            )}
          </span>

          {/* Resumen compacto: momento + dosis */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm text-text-muted">{entry.age_label}</span>
            <span className="text-text-muted" aria-hidden={true}>·</span>
            <span className="text-sm text-text-muted">{entry.dose_label}</span>
            {/* Badges en la misma línea del resumen */}
            {entry.is_externally_curated && (
              <ExternalSourceBadge sourceRef={entry.source_ref} />
            )}
            {entry.is_conditional && <ConditionalBadge />}
          </div>
        </div>

        {/* Chevron */}
        <ChevronDown
          aria-hidden={true}
          className={[
            "mt-0.5 h-4 w-4 shrink-0 text-text-muted transition-transform duration-200",
            isExpanded ? "rotate-180" : "",
          ].join(" ")}
        />
      </button>

      {/* Panel de detalle — oculto cuando colapsado */}
      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        hidden={!isExpanded}
      >
        <div className="border-t border-border px-4 py-4">
          {hasDetails ? (
            <div className="space-y-4">
              {/* Detalle técnico: Vía / Volumen / Intervalo */}
              {(entry.route !== null ||
                entry.dose_volume !== null ||
                entry.interval !== null) && (
                <dl className="flex flex-wrap gap-x-8 gap-y-3">
                  {entry.route !== null && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        Vía
                      </dt>
                      <dd className="mt-0.5 text-sm text-text">{entry.route}</dd>
                    </div>
                  )}
                  {entry.dose_volume !== null && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        Volumen
                      </dt>
                      <dd className="mt-0.5 text-sm text-text">
                        {entry.dose_volume}
                      </dd>
                    </div>
                  )}
                  {entry.interval !== null && (
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        Intervalo
                      </dt>
                      <dd className="mt-0.5 text-sm text-text">
                        {entry.interval}
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              {/* Observaciones a ancho completo — interlineado holgado */}
              {hasNotes && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">
                    Observaciones
                  </p>
                  <p className="text-sm leading-relaxed text-text-muted">
                    {entry.notes}
                  </p>
                </div>
              )}

              {/* Fuente externa — visible solo si fue curada fuera de la NTS 246 */}
              {entry.is_externally_curated && (
                <p className="text-xs text-text-muted">
                  <span className="font-medium">Fuente:</span>{" "}
                  {entry.source_ref}
                </p>
              )}

              {/*
               * CTA explícito a la ficha técnica de la vacuna.
               * Solo se renderiza cuando la vacuna tiene ficha publicada en /vacunas.
               * El enlace en el nombre es más discreto (link de texto); este es un
               * CTA claro para el usuario que ya está leyendo el detalle expandido.
               */}
              {fichaKeys.has(entry.vaccine_key) && (
                <Link
                  href={`/vacunas/${encodeURIComponent(entry.vaccine_key)}?from=calendario`}
                  aria-label={`Ver ficha técnica completa de ${entry.vaccine_label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                  className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <FileText aria-hidden={true} className="h-4 w-4 shrink-0" />
                  Ver ficha técnica
                </Link>
              )}
            </div>
          ) : (
            <>
              {/*
               * Sin detalles técnicos: solo se muestra el CTA si existe ficha,
               * de lo contrario el aviso de sin información adicional.
               */}
              {fichaKeys.has(entry.vaccine_key) ? (
                <Link
                  href={`/vacunas/${encodeURIComponent(entry.vaccine_key)}?from=calendario`}
                  aria-label={`Ver ficha técnica completa de ${entry.vaccine_label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                  className="inline-flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <FileText aria-hidden={true} className="h-4 w-4 shrink-0" />
                  Ver ficha técnica
                </Link>
              ) : (
                <p className="text-sm text-text-muted">
                  Sin información adicional disponible.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sección por sub-grupo (ej. "2 meses", "Gestante")
// ---------------------------------------------------------------------------

/** Props de la sección de un sub-grupo. */
interface VaccineSubGroupSectionProps {
  /** Sub-grupo con su etiqueta y entradas. */
  subGroup: VaccineSubGroup;
  /** Set de IDs de entradas actualmente expandidas. */
  expandedItems: Set<string>;
  /** Callback para alternar el estado de expansión de una entrada. */
  onToggleItem: (id: string) => void;
  /** Conjunto de vaccine_key con ficha publicada — se propaga a cada item. */
  fichaKeys: Set<string>;
}

/**
 * Sección de un sub-grupo dentro del panel del ciclo de vida seleccionado.
 *
 * Muestra la etiqueta del sub-grupo (ej. "2 meses") como encabezado h3 y debajo
 * la lista de items colapsables de cada vacuna.
 *
 * @param props sub-grupo, items expandidos y callback
 * @returns la sección con encabezado y lista de disclosure items
 */
function VaccineSubGroupSection({
  subGroup,
  expandedItems,
  onToggleItem,
  fichaKeys,
}: VaccineSubGroupSectionProps): JSX.Element {
  return (
    <div>
      {/* Encabezado del sub-grupo: edad o población */}
      <h3
        className="px-5 pb-2 pt-4 text-xs font-semibold uppercase tracking-wide text-text-muted"
        aria-label={`Vacunas del grupo: ${subGroup.label}`}
      >
        {subGroup.label}
      </h3>

      {/* Lista de items disclosure */}
      <div className="space-y-2 px-4 pb-4">
        {subGroup.entries.map((entry) => (
          <VaccineDisclosureItem
            key={entry.id}
            entry={entry}
            isExpanded={expandedItems.has(entry.id)}
            onToggle={onToggleItem}
            fichaKeys={fichaKeys}
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Constante de paginación progresiva
// ---------------------------------------------------------------------------

/**
 * Umbral de entradas visibles antes de mostrar el botón "Mostrar más".
 * El límite se aplica por sub-grupos completos: nunca se corta un sub-grupo
 * a la mitad, por lo que el total visible puede ser ligeramente mayor.
 * Al menos un sub-grupo siempre es visible, incluso si supera este número.
 */
const INITIAL_ENTRY_LIMIT = 8;

// ---------------------------------------------------------------------------
// Componente raíz exportado
// ---------------------------------------------------------------------------

/**
 * Vista interactiva del Calendario de Vacunación.
 *
 * Estado del componente:
 *   - `selected`: ciclo de vida actualmente seleccionado (default: "child").
 *   - `expandedItems`: Set de IDs de entradas expandidas (vacío al inicio y al
 *     cambiar de grupo — todas las entradas arrancan colapsadas).
 *   - `showAllSubGroups`: si false, se muestran solo los primeros sub-grupos
 *     hasta acumular ≥ INITIAL_ENTRY_LIMIT entradas. Un botón "Mostrar más"
 *     lo pone en true para revelar el resto de golpe. Se resetea a false al
 *     cambiar de grupo.
 *
 * @param props schedule — grupos del calendario devueltos por la API
 * @returns selector de grupo + panel con items colapsables, o estado vacío
 */
export function VaccinationScheduleView({
  schedule,
  fichaKeys,
  focusVaccineKey,
}: VaccinationScheduleViewProps): JSX.Element {
  // Default: "child" si existe; si no, el primer grupo disponible.
  const [selected, setSelected] = useState<VaccineLifeCourse | null>(() => {
    return (
      (schedule.find((g) => g.group === "child") ?? schedule[0])?.group ?? null
    );
  });

  // Set de IDs de entradas expandidas. Vacío al inicio: todas colapsadas.
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  // Controla si se muestran todos los sub-grupos o solo los iniciales.
  const [showAllSubGroups, setShowAllSubGroups] = useState(false);

  // Deep-link: selecciona el grupo, expande el item y hace scroll al montar.
  // Se ejecuta solo cuando `focusVaccineKey` está presente; si el key no existe
  // en el calendario no realiza ninguna acción (comportamiento normal).
  // `schedule` no muta durante el ciclo de vida del componente, por lo que se
  // omite de las dependencias intencionalmente — el efecto corre una sola vez.
  useEffect(() => {
    if (!focusVaccineKey) return;

    // Buscar la primera entrada que coincida con el vaccine_key solicitado.
    let foundGroup: VaccineLifeCourse | null = null;
    let foundEntryId: string | null = null;

    for (const g of schedule) {
      const match = g.entries.find((e) => e.vaccine_key === focusVaccineKey);
      if (match !== undefined) {
        foundGroup = g.group;
        foundEntryId = match.id;
        break;
      }
    }

    if (foundGroup === null || foundEntryId === null) return;

    // Seleccionar el grupo, expandir el item y revelar todos los sub-grupos
    // para que el item sea visible aunque esté más allá del límite inicial.
    setSelected(foundGroup);
    setExpandedItems(new Set([foundEntryId]));
    setShowAllSubGroups(true);

    // Scroll al disparador del item (botón del disclosure) tras dos ciclos de
    // animación, para garantizar que React terminó de renderizar los cambios
    // de estado anteriores antes de calcular la posición del elemento.
    const id = foundEntryId;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document
          .getElementById(`vax-item-btn-${id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusVaccineKey]);

  // Refs para botones de tab: permiten mover el foco con las flechas de teclado.
  const tabButtonRefs = useRef<Map<VaccineLifeCourse, HTMLButtonElement | null>>(
    new Map(),
  );

  // Estado vacío — la API devolvió [] (sin datos publicados o error de red).
  if (schedule.length === 0) {
    return (
      <div
        role="status"
        aria-label="El calendario de vacunación no está disponible en este momento"
        className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center"
      >
        <Syringe aria-hidden={true} className="h-8 w-8 text-text-muted opacity-50" />
        <p className="font-display text-base font-semibold text-text">
          Sin datos disponibles
        </p>
        <p className="max-w-sm text-sm text-text-muted">
          No se pudo cargar el calendario de vacunación. Verifica tu conexión
          o inténtalo nuevamente más tarde.
        </p>
      </div>
    );
  }

  const currentGroup = schedule.find((g) => g.group === selected);

  // Todos los sub-grupos del grupo seleccionado (puede ser un array largo).
  const allSubGroups =
    currentGroup !== undefined ? getSubGroups(currentGroup) : [];

  // Sub-grupos visibles según el estado de paginación.
  // Se acumulan sub-grupos completos hasta superar INITIAL_ENTRY_LIMIT entradas;
  // el primer sub-grupo siempre se muestra aunque supere el límite por sí solo.
  let visibleSubGroups: VaccineSubGroup[];
  let hiddenEntryCount: number;

  if (showAllSubGroups || allSubGroups.length === 0) {
    visibleSubGroups = allSubGroups;
    hiddenEntryCount = 0;
  } else {
    let accumulated = 0;
    const partial: VaccineSubGroup[] = [];
    for (const sg of allSubGroups) {
      // Parar cuando ya tenemos suficientes entradas Y al menos 1 sub-grupo.
      if (accumulated >= INITIAL_ENTRY_LIMIT && partial.length > 0) break;
      partial.push(sg);
      accumulated += sg.entries.length;
    }
    visibleSubGroups = partial;
    const totalEntries = allSubGroups.reduce(
      (sum, sg) => sum + sg.entries.length,
      0,
    );
    hiddenEntryCount = totalEntries - accumulated;
  }

  /**
   * Cambia el grupo seleccionado y resetea el estado de scroll/expansión:
   * todos los items quedan colapsados y se vuelve a la vista inicial
   * (primeros sub-grupos hasta INITIAL_ENTRY_LIMIT entradas).
   *
   * @param group ciclo de vida al que se navega
   */
  function handleTabSelect(group: VaccineLifeCourse): void {
    setSelected(group);
    setExpandedItems(new Set());
    setShowAllSubGroups(false);
  }

  /**
   * Alterna el estado de expansión de un item disclosure.
   *
   * @param id UUID de la entrada del calendario
   */
  function handleToggleItem(id: string): void {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  /**
   * Navegación por teclado en el tablist (WAI-ARIA Tabs Pattern).
   * Flechas ← → / Home / End mueven entre chips con roving tabIndex.
   *
   * @param e evento de teclado en el chip activo
   * @param currentIndex índice del chip que originó el evento
   */
  function handleTabKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void {
    let targetGroup: VaccineLifeCourse | undefined;

    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      targetGroup = schedule[(currentIndex + 1) % schedule.length]?.group;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      targetGroup =
        schedule[(currentIndex - 1 + schedule.length) % schedule.length]?.group;
    } else if (e.key === "Home") {
      e.preventDefault();
      targetGroup = schedule[0]?.group;
    } else if (e.key === "End") {
      e.preventDefault();
      targetGroup = schedule[schedule.length - 1]?.group;
    }

    if (targetGroup !== undefined) {
      handleTabSelect(targetGroup);
      tabButtonRefs.current.get(targetGroup)?.focus();
    }
  }

  return (
    <section
      aria-label="Calendario de vacunación por ciclo de vida"
      className="mt-8 space-y-4"
    >
      {/* ── Selector móvil: <select> nativo ───────────────────────────────── */}
      <div className="sm:hidden">
        <label
          htmlFor="vax-group-select"
          className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-text-muted"
        >
          Grupo de vacunación
        </label>
        <select
          id="vax-group-select"
          aria-label="Selecciona un grupo de vacunación"
          value={selected ?? ""}
          onChange={(e) => {
            handleTabSelect(e.target.value as VaccineLifeCourse);
          }}
          className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:ring-offset-background"
        >
          {schedule.map((g) => (
            <option key={g.group} value={g.group}>
              {TAB_LABELS[g.group]}
            </option>
          ))}
        </select>
      </div>

      {/* ── Selector desktop: chips / segmented control ───────────────────── */}
      {/*
        role=tablist + role=tab con roving tabIndex.
        Solo el chip activo tiene tabIndex=0; los demás en -1.
        Flechas ← → navegan entre chips con handleTabKeyDown.
      */}
      <div
        role="tablist"
        aria-label="Selecciona un grupo de vacunación"
        className="hidden flex-wrap gap-2 sm:flex"
      >
        {schedule.map((g, index) => {
          const isSelected = selected === g.group;
          return (
            <button
              key={g.group}
              id={`vax-tab-${g.group}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`vax-panel-${g.group}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => {
                handleTabSelect(g.group);
              }}
              onKeyDown={(e) => {
                handleTabKeyDown(e, index);
              }}
              ref={(el) => {
                tabButtonRefs.current.set(g.group, el);
              }}
              className={[
                "rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                "focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                isSelected
                  ? "border-primary bg-primary text-white"
                  : "border-border bg-surface text-text-muted hover:border-primary/50 hover:text-text",
              ].join(" ")}
            >
              {TAB_LABELS[g.group]}
            </button>
          );
        })}
      </div>

      {/* ── Panel del grupo seleccionado ──────────────────────────────────── */}
      {currentGroup !== undefined && (
        <div
          id={`vax-panel-${currentGroup.group}`}
          role="tabpanel"
          aria-labelledby={`vax-tab-${currentGroup.group}`}
          aria-label={`Vacunación — ${TAB_LABELS[currentGroup.group]}`}
          tabIndex={0}
          className="overflow-hidden rounded-2xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          {/* Encabezado del grupo (nombre largo de la API) */}
          <div className="border-b border-border bg-surface px-5 py-4">
            <h2 className="font-display text-base font-semibold text-text">
              {currentGroup.label}
            </h2>
            <p className="mt-0.5 text-xs text-text-muted" aria-hidden={true}>
              {currentGroup.entries.length}{" "}
              {currentGroup.entries.length === 1 ? "vacuna" : "vacunas"} en el
              esquema
            </p>
          </div>

          {/* Sub-grupos con items colapsables */}
          {visibleSubGroups.length > 0 ? (
            <div className="divide-y divide-border">
              {visibleSubGroups.map((subGroup) => (
                <VaccineSubGroupSection
                  key={subGroup.label}
                  subGroup={subGroup}
                  expandedItems={expandedItems}
                  onToggleItem={handleToggleItem}
                  fichaKeys={fichaKeys}
                />
              ))}

              {/* Botón "Mostrar más" — solo cuando hay entradas ocultas */}
              {hiddenEntryCount > 0 && (
                <div className="border-t border-border px-5 py-4">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllSubGroups(true);
                    }}
                    aria-label={`Mostrar las ${hiddenEntryCount} ${hiddenEntryCount === 1 ? "vacuna restante" : "vacunas restantes"} de este grupo`}
                    className={[
                      "inline-flex items-center gap-2 rounded-full border border-border",
                      "bg-surface px-4 py-2 text-sm font-medium text-text-muted",
                      "transition-colors hover:border-primary/50 hover:bg-surface-elevated hover:text-text",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      "focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    ].join(" ")}
                  >
                    <ChevronDown aria-hidden={true} className="h-4 w-4 shrink-0" />
                    Mostrar {hiddenEntryCount}{" "}
                    {hiddenEntryCount === 1 ? "vacuna más" : "vacunas más"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div role="status" className="px-5 py-6 text-sm text-text-muted">
              Sin entradas disponibles para este grupo.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
