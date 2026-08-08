"use client";

/**
 * CalculatorForm — formulario de entradas de una calculadora clínica.
 *
 * Renderiza un control por cada `CalculatorField` (number/select) con label
 * visible, `inputMode` numérico, atributos `min/max/step` y altura táctil
 * ≥44px. Mantiene el estado local de los valores como strings (lo que escribe
 * el usuario) y notifica al padre un mapa tipado `CalculatorInputs` con los
 * números ya parseados, para permitir el cálculo en vivo sin botón submit.
 */

import { useCallback, useId, useState } from "react";
import {
  isFieldVisible,
  type Calculator,
  type CalculatorField,
  type CalculatorInputs,
} from "@/lib/calculators";

/** Props de `CalculatorForm`. */
export interface CalculatorFormProps {
  /** Calculadora cuyos campos se renderizan. */
  calculator: Calculator;
  /** Callback con los valores tipados cada vez que cambian. */
  onChange: (inputs: CalculatorInputs) => void;
}

/**
 * Convierte el estado de strings crudos a un mapa de valores tipados.
 *
 * Los campos `number` se parsean a `number` (o `undefined` si están vacíos o
 * no son numéricos); los `select` se pasan tal cual.
 *
 * @param fields campos de la calculadora
 * @param raw estado actual (valores como strings)
 * @returns el mapa de entradas tipado para `compute`
 */
function toTypedInputs(
  fields: readonly CalculatorField[],
  raw: Readonly<Record<string, string>>,
): CalculatorInputs {
  const result: Record<string, number | string | undefined> = {};
  for (const field of fields) {
    const value = raw[field.key] ?? "";
    if (field.type === "number") {
      if (value.trim() === "") {
        result[field.key] = undefined;
      } else {
        const parsed = Number(value);
        result[field.key] = Number.isFinite(parsed) ? parsed : undefined;
      }
    } else {
      result[field.key] = value.length > 0 ? value : undefined;
    }
  }
  return result;
}

/**
 * Formulario de entradas con cálculo en vivo.
 *
 * @param props la calculadora y el callback de cambios
 * @returns el formulario con un control por campo
 */
export function CalculatorForm({ calculator, onChange }: CalculatorFormProps): JSX.Element {
  const fieldIdPrefix = useId();
  const [values, setValues] = useState<Record<string, string>>({});

  /** Actualiza un campo y notifica el mapa tipado al padre. */
  const updateField = useCallback(
    (key: string, value: string) => {
      setValues((prev) => {
        const next = { ...prev, [key]: value };
        onChange(toTypedInputs(calculator.fields, next));
        return next;
      });
    },
    [calculator.fields, onChange],
  );

  return (
    <form
      // Sin submit real: el cálculo es en vivo. Se evita recargar la página.
      onSubmit={(event) => event.preventDefault()}
      className="space-y-4"
      aria-label={`Entradas de ${calculator.name}`}
    >
      {calculator.fields.filter((field) => isFieldVisible(field, values)).map((field) => {
        const fieldId = `${fieldIdPrefix}-${field.key}`;
        const helpId = field.help ? `${fieldId}-help` : undefined;
        const value = values[field.key] ?? "";

        return (
          <div key={field.key} className="space-y-1.5">
            <label
              htmlFor={fieldId}
              className="block text-sm font-medium text-text"
            >
              {field.label}
              {field.unit ? (
                <span className="ml-1 font-normal text-text-muted">
                  ({field.unit})
                </span>
              ) : null}
            </label>

            {field.type === "select" ? (
              <select
                id={fieldId}
                value={value}
                aria-describedby={helpId}
                onChange={(event) => updateField(field.key, event.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-text transition-colors focus:border-primary focus:outline-none"
              >
                <option value="">Selecciona…</option>
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={fieldId}
                type="number"
                inputMode="decimal"
                value={value}
                min={field.min}
                max={field.max}
                step={field.step}
                aria-describedby={helpId}
                onChange={(event) => updateField(field.key, event.target.value)}
                className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-text placeholder:text-text-muted transition-colors focus:border-primary focus:outline-none"
              />
            )}

            {field.help ? (
              <p id={helpId} className="text-xs text-text-muted">
                {field.help}
              </p>
            ) : null}
          </div>
        );
      })}
    </form>
  );
}
