/**
 * Tests unitarios del Interaction Checker.
 *
 * Cubre `getInteractionBetween` (par en ambos sentidos, par grave conocido,
 * par sin dato) y `checkInteractions` (todas las combinaciones sin repetir,
 * `none` para los sin dato, conteo correcto del resumen). Usa los ids reales
 * de `mock-drug-details.ts`. Determinista: los datos son mock estáticos.
 */

import { describe, expect, it } from "vitest";
import {
  checkInteractions,
  getInteractionBetween,
  type InteractionDrugRef,
} from "@/lib/interactions";

const WARFARINA = "drg-warfarina";
const IBUPROFENO = "drg-ibuprofeno";
const AMOXICILINA = "drg-amoxicilina";
const METFORMINA = "drg-metformina";
const SALBUTAMOL = "drg-salbutamol";

describe("getInteractionBetween", () => {
  it("par grave conocido: warfarina + ibuprofeno → severity 'severe'", () => {
    const detail = getInteractionBetween(WARFARINA, IBUPROFENO);
    expect(detail).not.toBeNull();
    expect(detail?.severity).toBe("severe");
    expect(detail?.clinical_effect).toBeTruthy();
    expect(detail?.management).toBeTruthy();
  });

  it("detecta el par en sentido inverso (ibuprofeno + warfarina)", () => {
    const detail = getInteractionBetween(IBUPROFENO, WARFARINA);
    expect(detail?.severity).toBe("severe");
  });

  it("encuentra una interacción declarada sólo en la ficha del segundo fármaco", () => {
    // 'drg-furosemida' no tiene ficha propia, pero metformina la declara.
    const detail = getInteractionBetween("drg-furosemida", METFORMINA);
    expect(detail?.severity).toBe("moderate");
  });

  it("par sin dato → null (salbutamol + metformina)", () => {
    const detail = getInteractionBetween(SALBUTAMOL, METFORMINA);
    expect(detail).toBeNull();
  });

  it("id inexistente → null sin lanzar", () => {
    const detail = getInteractionBetween("drg-inexistente", WARFARINA);
    expect(detail).toBeNull();
  });
});

describe("checkInteractions", () => {
  /** Construye una referencia mínima a partir de un id (genérico ilustrativo). */
  function ref(id: string): InteractionDrugRef {
    return { id, generic_name: id.replace("drg-", "") };
  }

  it("con 2 fármacos genera 1 par", () => {
    const result = checkInteractions([ref(WARFARINA), ref(IBUPROFENO)]);
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0]?.severity).toBe("severe");
  });

  it("marca 'none' y detalle null en pares sin interacción conocida", () => {
    const result = checkInteractions([ref(SALBUTAMOL), ref(METFORMINA)]);
    expect(result.pairs[0]?.severity).toBe("none");
    expect(result.pairs[0]?.clinical_effect).toBeNull();
    expect(result.pairs[0]?.management).toBeNull();
  });

  it("genera todas las combinaciones sin repetir: 5 fármacos → C(5,2)=10 pares", () => {
    const drugs = [
      ref(WARFARINA),
      ref(IBUPROFENO),
      ref(AMOXICILINA),
      ref(METFORMINA),
      ref(SALBUTAMOL),
    ];
    const result = checkInteractions(drugs);
    expect(result.pairs).toHaveLength(10);

    // No hay pares duplicados ni un fármaco emparejado consigo mismo.
    const keys = result.pairs.map((p) => `${p.drugA.id}|${p.drugB.id}`);
    expect(new Set(keys).size).toBe(10);
    expect(result.pairs.every((p) => p.drugA.id !== p.drugB.id)).toBe(true);
  });

  it("el resumen cuenta severe/contraindicated y total correctamente", () => {
    // Pares con dato: warfarina+ibuprofeno (severe), warfarina+amoxicilina
    // (moderate). El resto (con salbutamol/metformina) son 'none'.
    const result = checkInteractions([
      ref(WARFARINA),
      ref(IBUPROFENO),
      ref(AMOXICILINA),
      ref(SALBUTAMOL),
    ]);
    expect(result.summary.severe).toBe(1);
    expect(result.summary.contraindicated).toBe(0);
    // total = pares con severidad ≠ 'none' (severe + moderate).
    expect(result.summary.total).toBe(2);
  });

  it("con un solo fármaco no genera pares", () => {
    const result = checkInteractions([ref(WARFARINA)]);
    expect(result.pairs).toHaveLength(0);
    expect(result.summary).toEqual({ total: 0, severe: 0, contraindicated: 0 });
  });

  it("con lista vacía devuelve resumen en cero", () => {
    const result = checkInteractions([]);
    expect(result.pairs).toHaveLength(0);
    expect(result.summary.total).toBe(0);
  });
});
