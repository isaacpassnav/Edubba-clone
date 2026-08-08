"use client";

/**
 * Ruta `/pacientes` — lista "Mis pacientes" (EHR-lite).
 *
 * Muestra los pacientes del clínico autenticado con:
 *   - Banner legal (Ley N° 29733 + cifrado AES-256).
 *   - Búsqueda/orden client-side por alias.
 *   - Toggle "ver archivados" (refetch con ?archived=true).
 *   - Estado vacío con CTA "Registrar primer paciente".
 *   - Manejo de 503 ("módulo no disponible") con mensaje específico.
 *   - Etiquetas en español para sexo y estado.
 *
 * Accesibilidad:
 *   - Banner con role="note", lista con role="list".
 *   - Estados aria-live para loading/vacío/error.
 *   - Todos los controles con min-h-[44px] y focus-visible.
 */

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Loader2,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  listPatients,
  PatientApiError,
} from "@/lib/patients-api";
import type { PatientSummary, PatientSex } from "@medex/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Etiqueta en español para cada valor de PatientSex. */
const SEX_LABEL: Record<PatientSex, string> = {
  male: "Masculino",
  female: "Femenino",
  intersex: "Intersex",
  unknown: "Desconocido",
};

// ---------------------------------------------------------------------------
// Tipos locales
// ---------------------------------------------------------------------------

/** Estado de la carga de la lista. */
type ListState = "loading" | "ok" | "error" | "unavailable";

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

/**
 * Página de listado de pacientes del clínico autenticado.
 *
 * @returns la página `/pacientes`
 */
export default function PacientesPage(): JSX.Element {
  const headingId = useId();
  const searchId = useId();
  const statusId = useId();

  const [listState, setListState] = useState<ListState>("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");

  // ---------------------------------------------------------------------------
  // Fetch
  // ---------------------------------------------------------------------------

  /**
   * Carga la lista de pacientes activos o archivados según el toggle.
   *
   * @param archived si true, trae pacientes archivados
   */
  const fetchPatients = useCallback(async (archived: boolean): Promise<void> => {
    setListState("loading");
    setErrorMessage(null);
    try {
      const data = await listPatients(archived);
      setPatients(data);
      setListState("ok");
    } catch (err: unknown) {
      if (err instanceof PatientApiError && err.status === 503) {
        setListState("unavailable");
      } else {
        const msg =
          err instanceof Error ? err.message : "Error inesperado al cargar pacientes.";
        setErrorMessage(msg);
        setListState("error");
      }
    }
  }, []);

  useEffect(() => {
    void fetchPatients(showArchived);
  }, [fetchPatients, showArchived]);

  // ---------------------------------------------------------------------------
  // Filtrado client-side por alias
  // ---------------------------------------------------------------------------

  const filtered = patients.filter((p) =>
    p.display_alias.toLowerCase().includes(query.toLowerCase().trim()),
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <main
      className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6"
      aria-labelledby={headingId}
    >
      {/* Encabezado */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Users aria-hidden={true} className="h-7 w-7 text-primary" />
          <h1
            id={headingId}
            className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl"
          >
            Mis pacientes
          </h1>
        </div>

        <Link
          href="/pacientes/nuevo"
          aria-label="Registrar nuevo paciente"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <UserPlus aria-hidden={true} className="h-4 w-4" />
          Nuevo paciente
        </Link>
      </div>

      {/* Banner legal */}
      <div
        role="note"
        aria-label="Aviso legal de datos de salud"
        className="mt-6 flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-text-muted"
      >
        <ShieldCheck
          aria-hidden={true}
          className="mt-0.5 h-4 w-4 shrink-0 text-primary"
        />
        <span>
          Los datos se almacenan cifrados (AES-256). Eres responsable del
          secreto profesional y del consentimiento informado (Ley N° 29733).
        </span>
      </div>

      {/* Controles: búsqueda + toggle archivados */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        {/* Buscador por alias */}
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 focus-within:border-primary">
          <Search aria-hidden={true} className="h-4 w-4 shrink-0 text-text-muted" />
          <label htmlFor={searchId} className="sr-only">
            Buscar paciente por alias
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por alias..."
            autoComplete="off"
            aria-label="Buscar paciente por alias"
            className="h-10 w-full bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none"
          />
        </div>

        {/* Toggle ver archivados */}
        <button
          type="button"
          onClick={() => {
            setShowArchived((prev) => !prev);
            setQuery("");
          }}
          aria-pressed={showArchived}
          aria-label={
            showArchived
              ? "Mostrando pacientes archivados — clic para ver activos"
              : "Mostrando pacientes activos — clic para ver archivados"
          }
          className={[
            "inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            showArchived
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-surface text-text-muted hover:border-primary/50 hover:text-text",
          ].join(" ")}
        >
          <Archive aria-hidden={true} className="h-4 w-4" />
          {showArchived ? "Archivados" : "Ver archivados"}
        </button>
      </div>

      {/* Área de contenido — estados */}
      <div
        id={statusId}
        role="status"
        aria-live="polite"
        aria-atomic={false}
        className="mt-6"
      >
        {/* Loading */}
        {listState === "loading" && (
          <div className="flex items-center gap-2 py-8 text-sm text-text-muted">
            <Loader2 aria-hidden={true} className="h-5 w-5 animate-spin text-primary" />
            Cargando pacientes...
          </div>
        )}

        {/* Error 503 — módulo no disponible */}
        {listState === "unavailable" && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-severity-moderate/40 bg-severity-moderate/10 px-4 py-4 text-sm text-text"
          >
            <AlertCircle
              aria-hidden={true}
              className="mt-0.5 h-5 w-5 shrink-0 text-severity-moderate"
            />
            <div>
              <p className="font-medium">Módulo no disponible</p>
              <p className="mt-0.5 text-text-muted">
                El módulo de pacientes aún no está disponible. Contacta al
                administrador.
              </p>
            </div>
          </div>
        )}

        {/* Error genérico */}
        {listState === "error" && errorMessage !== null && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-severity-severe/40 bg-severity-severe/10 px-4 py-4 text-sm text-text"
          >
            <AlertCircle
              aria-hidden={true}
              className="mt-0.5 h-5 w-5 shrink-0 text-severity-severe"
            />
            <div>
              <p className="font-medium">Error al cargar pacientes</p>
              <p className="mt-0.5 text-text-muted">{errorMessage}</p>
              <button
                type="button"
                onClick={() => void fetchPatients(showArchived)}
                className="mt-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              >
                Reintentar
              </button>
            </div>
          </div>
        )}

        {/* Lista vacía (cargó OK pero sin pacientes) */}
        {listState === "ok" && filtered.length === 0 && query.length === 0 && (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border bg-surface px-6 py-14 text-center">
            <Users aria-hidden={true} className="h-10 w-10 text-text-muted opacity-40" />
            <div>
              <p className="font-display text-base font-semibold text-text">
                {showArchived ? "Sin pacientes archivados" : "Sin pacientes registrados"}
              </p>
              <p className="mt-1 text-sm text-text-muted">
                {showArchived
                  ? "No tienes pacientes archivados."
                  : "Registra a tu primer paciente para comenzar."}
              </p>
            </div>
            {!showArchived && (
              <Link
                href="/pacientes/nuevo"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-background transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <UserPlus aria-hidden={true} className="h-4 w-4" />
                Registrar primer paciente
              </Link>
            )}
          </div>
        )}

        {/* Sin resultados de búsqueda */}
        {listState === "ok" && filtered.length === 0 && query.length > 0 && (
          <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-10 text-center">
            <p className="text-sm text-text-muted">
              Sin resultados para{" "}
              <span className="font-medium text-text">
                &laquo;{query.trim()}&raquo;
              </span>
              .
            </p>
          </div>
        )}

        {/* Lista de pacientes */}
        {listState === "ok" && filtered.length > 0 && (
          <ul
            aria-label={`${filtered.length} paciente${filtered.length === 1 ? "" : "s"}`}
            className="flex flex-col gap-2"
          >
            {filtered.map((patient) => (
              <PatientCard key={patient.id} patient={patient} />
            ))}
          </ul>
        )}
      </div>

      {/* Disclaimer al pie */}
      <p className="mt-10 border-t border-border pt-4 text-xs text-text-muted">
        Referencia clínica. Edubba cifra estos datos y no los comparte. El
        profesional es responsable del secreto profesional.
      </p>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Sub-componente: tarjeta de paciente
// ---------------------------------------------------------------------------

/** Props de la tarjeta de paciente. */
interface PatientCardProps {
  patient: PatientSummary;
}

/**
 * Tarjeta de resumen de un paciente en la lista.
 *
 * @param props paciente a mostrar
 * @returns tarjeta enlazable a la ficha del paciente
 */
function PatientCard({ patient }: PatientCardProps): JSX.Element {
  const isArchived = patient.archived_at !== null;

  return (
    <li>
      <Link
        href={`/pacientes/${encodeURIComponent(patient.id)}`}
        aria-label={`Ver ficha de ${patient.display_alias}`}
        className={[
          "flex min-h-[56px] flex-col gap-1 rounded-xl border bg-surface px-4 py-3",
          "transition-colors hover:border-primary/50 hover:bg-surface-elevated",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "sm:flex-row sm:items-center sm:justify-between sm:gap-4",
          isArchived ? "opacity-60" : "",
        ].join(" ")}
      >
        {/* Alias + metadatos */}
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-text">
            {patient.display_alias}
          </span>
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            {patient.sex !== null && (
              <span>{SEX_LABEL[patient.sex]}</span>
            )}
          </div>
        </div>

        {/* Chips de estado */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Consentimiento */}
          {patient.has_consent ? (
            <span
              aria-label="Tiene consentimiento informado registrado"
              className="inline-flex items-center gap-1 rounded-md bg-severity-none/15 px-2 py-0.5 text-xs font-medium text-severity-none"
            >
              <CheckCircle2 aria-hidden={true} className="h-3 w-3" />
              Consentimiento
            </span>
          ) : (
            <span
              aria-label="Sin consentimiento informado"
              className="inline-flex items-center gap-1 rounded-md bg-severity-severe/10 px-2 py-0.5 text-xs font-medium text-severity-severe"
            >
              Sin consentimiento
            </span>
          )}

          {/* Estado activo / archivado */}
          {isArchived ? (
            <span
              aria-label="Paciente archivado"
              className="inline-flex items-center gap-1 rounded-md bg-surface-elevated border border-border px-2 py-0.5 text-xs font-medium text-text-muted"
            >
              <Archive aria-hidden={true} className="h-3 w-3" />
              Archivado
            </span>
          ) : (
            <span
              aria-label="Paciente activo"
              className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
            >
              Activo
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}
