"use client";

/**
 * Ruta `/casos/[id]` — detalle interactivo de un caso clínico de estudio.
 *
 * Muestra el escenario clínico, las herramientas relacionadas (links a escalas
 * y calculadoras de Edubba), las preguntas de opción múltiple interactivas
 * (radiogroup accesible) y los puntos clave de aprendizaje.
 *
 * Interactividad de las preguntas:
 *   - El usuario selecciona una opción → se revela si es correcta o incorrecta.
 *   - La explicación clínica se muestra inmediatamente tras la selección.
 *   - Navegación completa por teclado (radiogroup nativo).
 *
 * PRIVACIDAD: no se persiste ninguna respuesta. El estado vive solo en
 * la memoria del componente durante la sesión (sin localStorage, sin fetch).
 */

import { useCallback, useId, useState } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Lightbulb,
  Wrench,
  XCircle,
} from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { getCase } from "@/lib/cases/registry";
import type { CaseQuestion } from "@/lib/cases/types";

/** Props de la página de detalle del caso. */
interface CaseDetailPageProps {
  params: { id: string };
}

/** Props del componente de una pregunta interactiva. */
interface QuestionCardProps {
  question: CaseQuestion;
  questionIndex: number;
}

/**
 * Componente de pregunta de opción múltiple con respuesta interactiva.
 *
 * El radiogroup usa `aria-labelledby` al enunciado para accesibilidad.
 * Muestra correcto/incorrecto + explicación una vez que el usuario elige.
 * No permite cambiar la respuesta tras seleccionar (comportamiento educativo).
 *
 * @param props pregunta e índice dentro del caso
 * @returns el card de la pregunta con opciones y feedback
 */
function QuestionCard({
  question,
  questionIndex,
}: QuestionCardProps): JSX.Element {
  const labelId = useId();
  const [selected, setSelected] = useState<number | null>(null);

  const isAnswered = selected !== null;
  const isCorrect = selected === question.correctIndex;

  /** Registra la opción elegida (solo la primera vez). */
  const handleSelect = useCallback(
    (index: number): void => {
      // No permitir cambio una vez respondido (fuerza reflexión previa).
      if (isAnswered) return;
      setSelected(index);
    },
    [isAnswered],
  );

  return (
    <div className="rounded-2xl border border-border bg-surface p-5">
      {/* Enunciado de la pregunta */}
      <p
        id={labelId}
        className="mb-4 flex gap-2 text-sm font-medium text-text"
      >
        <span
          aria-hidden="true"
          className="font-display text-xs font-semibold text-text-muted"
        >
          {questionIndex + 1}.
        </span>
        <span>{question.prompt}</span>
      </p>

      {/* Opciones de respuesta como radiogroup */}
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-label={`Opciones de la pregunta ${questionIndex + 1}`}
        className="space-y-2"
      >
        {question.options.map((option, index) => {
          const optionId = `${labelId}-opt-${index}`;
          const isSelected = selected === index;
          const isThisCorrect = index === question.correctIndex;

          // Estilos de la opción según estado.
          let optionStyle =
            "border-border bg-surface-elevated text-text-muted hover:border-primary/30 hover:text-text";

          if (isAnswered) {
            if (isThisCorrect) {
              optionStyle =
                "border-severity-none/60 bg-severity-none/10 text-text";
            } else if (isSelected && !isThisCorrect) {
              optionStyle =
                "border-severity-severe/60 bg-severity-severe/10 text-text";
            } else {
              optionStyle = "border-border bg-surface-elevated text-text-muted opacity-60";
            }
          } else if (isSelected) {
            optionStyle = "border-primary/60 bg-primary/10 text-text";
          }

          return (
            <label
              key={index}
              htmlFor={optionId}
              className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                isAnswered ? "cursor-default" : ""
              } ${optionStyle}`}
            >
              <input
                id={optionId}
                type="radio"
                name={`question-${question.id}`}
                value={index}
                checked={isSelected}
                onChange={() => handleSelect(index)}
                disabled={isAnswered}
                aria-label={`Opción ${index + 1}: ${option}`}
                className="h-4 w-4 shrink-0 accent-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <span className="flex-1">{option}</span>
              {/* Iconos de feedback solo cuando está respondido */}
              {isAnswered && isThisCorrect && (
                <CheckCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-severity-none"
                />
              )}
              {isAnswered && isSelected && !isThisCorrect && (
                <XCircle
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-severity-severe"
                />
              )}
            </label>
          );
        })}
      </div>

      {/* Feedback y explicación — visible solo tras responder */}
      {isAnswered && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={`mt-4 rounded-xl border px-4 py-3 ${
            isCorrect
              ? "border-severity-none/40 bg-severity-none/10"
              : "border-severity-severe/40 bg-severity-severe/10"
          }`}
        >
          <p
            className={`mb-1 text-sm font-semibold ${
              isCorrect ? "text-severity-none" : "text-severity-severe"
            }`}
          >
            {isCorrect ? "Correcto" : "Incorrecto"}
          </p>
          <p className="text-sm text-text">{question.explanation}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Página de detalle de un caso clínico de estudio.
 *
 * PRIVACIDAD: ninguna respuesta ni estado del cuestionario se persiste
 * fuera del componente. Sin localStorage, sin cookies, sin fetch.
 *
 * @param props parámetros de ruta con el id del caso
 * @returns la página del caso, o 404 si el id no existe
 */
export default function CaseDetailPage({
  params,
}: CaseDetailPageProps): JSX.Element {
  const caso = getCase(params.id);

  if (!caso) {
    notFound();
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />

      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      {/* Navegación de regreso al índice (contextual, en el main) */}
      <Link
        href="/casos"
        className="inline-flex items-center gap-1.5 rounded-lg py-1 pr-2 text-sm text-text-muted transition-colors hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="Volver al índice de casos"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Volver a Casos
      </Link>

      {/* Encabezado del caso */}
      <header className="mt-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            <BookOpen aria-hidden="true" className="h-3 w-3" />
            Caso clínico
          </span>
          {caso.isExample === true && (
            <span className="rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-xs text-text-muted">
              Ejemplo
            </span>
          )}
          {caso.level !== undefined && (
            <span className="rounded-md bg-surface-elevated px-2 py-0.5 text-xs text-text-muted">
              {caso.level === "basico"
                ? "Básico"
                : caso.level === "intermedio"
                  ? "Intermedio"
                  : "Avanzado"}
            </span>
          )}
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          {caso.title}
        </h1>
        <p className="text-sm text-text-muted">{caso.summary}</p>
      </header>

      {/* Escenario clínico */}
      <section aria-labelledby="scenario-heading" className="mt-8">
        <h2
          id="scenario-heading"
          className="mb-3 font-display text-lg font-semibold text-text"
        >
          Escenario
        </h2>
        <div className="rounded-2xl border border-border bg-surface px-5 py-4">
          {/* Párrafos separados por saltos de línea del texto del escenario */}
          {caso.scenario.split("\n").map((paragraph, i) =>
            paragraph.trim().length > 0 ? (
              <p
                key={i}
                className={`text-sm text-text${i > 0 ? " mt-3" : ""}`}
              >
                {paragraph}
              </p>
            ) : null,
          )}
        </div>
      </section>

      {/* Herramientas relacionadas */}
      {caso.tools !== undefined && caso.tools.length > 0 && (
        <section aria-labelledby="tools-heading" className="mt-8">
          <h2
            id="tools-heading"
            className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-text"
          >
            <Wrench aria-hidden="true" className="h-5 w-5 text-primary" />
            Herramientas relacionadas
          </h2>
          <div className="flex flex-wrap gap-3">
            {caso.tools.map((tool) => (
              <Link
                key={tool.href}
                href={tool.href}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`Abrir herramienta: ${tool.label}`}
              >
                {tool.label}
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Preguntas interactivas */}
      <section aria-labelledby="questions-heading" className="mt-8">
        <h2
          id="questions-heading"
          className="mb-4 font-display text-lg font-semibold text-text"
        >
          Preguntas
        </h2>
        <div className="space-y-5">
          {caso.questions.map((question, index) => (
            <QuestionCard
              key={question.id}
              question={question}
              questionIndex={index}
            />
          ))}
        </div>
      </section>

      {/* Puntos clave de aprendizaje */}
      <section aria-labelledby="keypoints-heading" className="mt-8">
        <h2
          id="keypoints-heading"
          className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-text"
        >
          <Lightbulb aria-hidden="true" className="h-5 w-5 text-primary" />
          Puntos clave
        </h2>
        <div className="rounded-2xl border border-border bg-surface px-5 py-4">
          <ul
            className="space-y-3"
            aria-label="Puntos clave del caso"
          >
            {caso.keyPoints.map((point, index) => (
              <li
                key={index}
                className="flex items-start gap-3 text-sm text-text"
              >
                <span
                  aria-hidden="true"
                  className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                />
                {point}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Fuente */}
      {caso.source !== undefined && (
        <section
          aria-label="Fuente del caso"
          className="mt-8 rounded-2xl border border-border bg-surface px-4 py-4"
        >
          <h2 className="text-xs font-medium uppercase tracking-wide text-text-muted">
            Fuente
          </h2>
          <p className="mt-1 text-sm text-text-muted">{caso.source}</p>
        </section>
      )}

      {/* Disclaimer al pie */}
      <p className="mt-6 border-t border-border pt-4 text-xs text-text-muted">
        Material educativo. No constituye guía de práctica clínica ni
        reemplaza la evaluación clínica profesional supervisada.
      </p>
      </main>
    </div>
  );
}
