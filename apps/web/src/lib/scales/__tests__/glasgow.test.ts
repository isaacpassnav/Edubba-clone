/**
 * Tests unitarios de las escalas de Glasgow: GCS simple (`GLASGOW`) y GCS con
 * respuesta pupilar (`GLASGOW_PUPILAR`).
 *
 * Cubre el scoring aditivo, la resta pupilar (GCS-P), los límites de banda, el
 * mínimo posible, el flag `complete` y la integridad estructural (rangos de
 * ítems y cobertura de bandas sin huecos). El motor `scoreScale` es puro.
 */

import { describe, expect, it } from "vitest";
import { GLASGOW } from "../glasgow";
import { GLASGOW_PUPILAR } from "../glasgow-pupilar";
import { scoreScale } from "../score";

/** Respuestas de la GCS simple (3 ítems). */
function gcs(ocular: number, verbal: number, motora: number) {
  return { glasgow_ocular: ocular, glasgow_verbal: verbal, glasgow_motora: motora };
}

/** Respuestas de la GCS-P (4 ítems, incluye pupilas). */
function gcsp(ocular: number, verbal: number, motora: number, pupilas: number) {
  return { ...gcs(ocular, verbal, motora), glasgow_pupilas: pupilas };
}

// ---------------------------------------------------------------------------
// GCS simple (GLASGOW)
// ---------------------------------------------------------------------------

describe("GCS simple — scoring y bandas", () => {
  it("ojos=4, verbal=5, motora=6 → total 15, banda Leve", () => {
    const r = scoreScale(GLASGOW, gcs(4, 5, 6));
    expect(r.total).toBe(15);
    expect(r.band?.label).toBe("Leve");
    expect(r.complete).toBe(true);
  });

  it("total 8 → Severo; total 9 → Moderado (límite 8/9)", () => {
    expect(scoreScale(GLASGOW, gcs(1, 1, 6)).band?.label).toBe("Severo"); // 8
    expect(scoreScale(GLASGOW, gcs(2, 1, 6)).band?.label).toBe("Moderado"); // 9
  });

  it("total 12 → Moderado; total 13 → Leve (límite 12/13)", () => {
    expect(scoreScale(GLASGOW, gcs(1, 5, 6)).band?.label).toBe("Moderado"); // 12
    expect(scoreScale(GLASGOW, gcs(2, 5, 6)).band?.label).toBe("Leve"); // 13
  });

  it("mínimo 3 (1+1+1) → Severo", () => {
    const r = scoreScale(GLASGOW, gcs(1, 1, 1));
    expect(r.total).toBe(3);
    expect(r.band?.label).toBe("Severo");
  });

  it("falta un ítem → complete false", () => {
    expect(scoreScale(GLASGOW, { glasgow_ocular: 4, glasgow_verbal: 5 }).complete).toBe(false);
  });

  it("no incluye ítem pupilar y su rango es 3–15", () => {
    expect(GLASGOW.items).toHaveLength(3);
    expect(GLASGOW.items.some((i) => i.id === "glasgow_pupilas")).toBe(false);
    const minSum = GLASGOW.items.reduce((a, it) => a + Math.min(...it.options!.map((o) => o.value)), 0);
    const maxSum = GLASGOW.items.reduce((a, it) => a + Math.max(...it.options!.map((o) => o.value)), 0);
    expect(minSum).toBe(3);
    expect(maxSum).toBe(15);
  });

  it("bandas cubren 3–15 sin huecos ni solapamientos", () => {
    const sorted = [...GLASGOW.bands].sort((a, b) => a.min - b.min);
    expect(sorted[0]!.min).toBe(3);
    expect(sorted[sorted.length - 1]!.max).toBe(15);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i]!.min).toBe(sorted[i - 1]!.max + 1);
    }
  });
});

// ---------------------------------------------------------------------------
// GCS-P (GLASGOW_PUPILAR) — resta pupilar
// ---------------------------------------------------------------------------

describe("GCS-P — resta pupilar y bandas", () => {
  it("ojos=4, verbal=5, motora=2, pupilas=−1 → total 10 (GCS 11 − 1), Moderado", () => {
    const r = scoreScale(GLASGOW_PUPILAR, gcsp(4, 5, 2, -1));
    expect(r.total).toBe(10);
    expect(r.band?.label).toBe("Moderado");
    expect(r.complete).toBe(true);
  });

  it("el ítem pupilar negativo se RESTA (no se ignora)", () => {
    const sin = scoreScale(GLASGOW_PUPILAR, gcsp(4, 5, 2, 0)).total;
    const con = scoreScale(GLASGOW_PUPILAR, gcsp(4, 5, 2, -1)).total;
    expect(con).toBe(sin - 1);
  });

  it("mínimo posible: ojos=1, verbal=1, motora=1, pupilas=−2 → total 1, Severo", () => {
    const r = scoreScale(GLASGOW_PUPILAR, gcsp(1, 1, 1, -2));
    expect(r.total).toBe(1);
    expect(r.band?.label).toBe("Severo");
    expect(r.band?.severity).toBe("severe");
  });

  it("falta el ítem pupilar → complete false", () => {
    expect(scoreScale(GLASGOW_PUPILAR, gcs(4, 5, 6)).complete).toBe(false);
  });

  it("ítem pupilar: mínimo −2, máximo 0; bandas cubren 1–15", () => {
    const pup = GLASGOW_PUPILAR.items.find((i) => i.id === "glasgow_pupilas");
    const vals = pup!.options!.map((o) => o.value);
    expect(Math.min(...vals)).toBe(-2);
    expect(Math.max(...vals)).toBe(0);

    const sorted = [...GLASGOW_PUPILAR.bands].sort((a, b) => a.min - b.min);
    expect(sorted[0]!.min).toBe(1);
    expect(sorted[sorted.length - 1]!.max).toBe(15);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i]!.min).toBe(sorted[i - 1]!.max + 1);
    }
  });
});
