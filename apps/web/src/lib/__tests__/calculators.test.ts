/**
 * Tests unitarios de las calculadoras clínicas.
 *
 * Para cada `compute` se verifican casos válidos con valores conocidos (número
 * exacto y categoría/interpretación) y casos inválidos (negativos, cero,
 * faltantes) que deben devolver `null` y NUNCA `NaN`. Cubre además
 * `getCalculator` y `searchCalculators`. Todos los `compute` son puros.
 */

import { describe, expect, it } from "vitest";
import {
  CALCULATORS,
  getCalculator,
  searchCalculators,
  type Calculator,
} from "@/lib/calculators";

/** Recupera una calculadora por id (lanza si no existe). */
function calc(id: string): Calculator {
  const c = getCalculator(id);
  if (!c) {
    throw new Error(`Calculadora ausente: ${id}`);
  }
  return c;
}

describe("IMC", () => {
  const imc = calc("imc");

  it("peso 70 kg y talla 170 cm → 24.2 kg/m², categoría normal", () => {
    const result = imc.compute({ weight: 70, height: 170 });
    expect(result?.value).toBe(24.2);
    expect(result?.unit).toBe("kg/m²");
    expect(result?.interpretation).toContain("normal");
  });

  it("clasifica obesidad grado III (peso 120, talla 165 → 44.1)", () => {
    const result = imc.compute({ weight: 120, height: 165 });
    expect(result?.value).toBe(44.1);
    expect(result?.interpretation).toContain("Obesidad grado III");
  });

  it("peso negativo → null", () => {
    expect(imc.compute({ weight: -70, height: 170 })).toBeNull();
  });

  it("talla cero → null (no NaN/Infinity)", () => {
    expect(imc.compute({ weight: 70, height: 0 })).toBeNull();
  });

  it("campo faltante → null", () => {
    expect(imc.compute({ weight: 70 })).toBeNull();
  });
});

describe("Cockcroft-Gault (aclaramiento de creatinina)", () => {
  const cg = calc("aclaramiento-creatinina");

  it("varón 60 años, 80 kg, creatinina 1.0 → 88.9 mL/min", () => {
    const result = cg.compute({ age: 60, weight: 80, creatinine: 1.0, sex: "male" });
    // ((140-60)*80)/(72*1.0) = 6400/72 = 88.888... → 88.9
    expect(result?.value).toBe(88.9);
    expect(result?.unit).toBe("mL/min");
  });

  it("mujer con los mismos valores aplica factor 0.85 → 75.6 mL/min", () => {
    const result = cg.compute({ age: 60, weight: 80, creatinine: 1.0, sex: "female" });
    // 88.888... × 0.85 = 75.555... → 75.6
    expect(result?.value).toBe(75.6);
    expect(result?.formula).toContain("0.85");
  });

  it("creatinina cero → null (evita división por cero / Infinity)", () => {
    expect(cg.compute({ age: 60, weight: 80, creatinine: 0, sex: "male" })).toBeNull();
  });

  it("sexo sin seleccionar → null", () => {
    expect(cg.compute({ age: 60, weight: 80, creatinine: 1.0 })).toBeNull();
  });

  it("edad ≥ 140 (numerador ≤ 0) → null, nunca valor negativo", () => {
    const result = cg.compute({ age: 140, weight: 80, creatinine: 1.0, sex: "male" });
    expect(result).toBeNull();
  });
});

describe("Dosis por peso (mg/kg)", () => {
  const dose = calc("dosis-por-peso");

  it("70 kg × 10 mg/kg → 700 mg", () => {
    const result = dose.compute({ weight: 70, dose: 10 });
    expect(result?.value).toBe(700);
    expect(result?.unit).toBe("mg");
  });

  it("reparte en tomas: 700 mg ÷ 2 → 350 mg/toma", () => {
    const result = dose.compute({ weight: 70, dose: 10, divisions: 2 });
    expect(result?.value).toBe(350);
    expect(result?.unit).toBe("mg/toma");
  });

  it("peso cero → null", () => {
    expect(dose.compute({ weight: 0, dose: 10 })).toBeNull();
  });

  it("dosis faltante → null", () => {
    expect(dose.compute({ weight: 70 })).toBeNull();
  });
});

describe("Dosis pediátrica por peso", () => {
  const ped = calc("dosis-pediatrica");

  it("15 kg × 40 mg/kg/día ÷ 3 tomas → 200 mg/toma", () => {
    const result = ped.compute({ weight: 15, dailyDose: 40, doses: 3 });
    // 15 × 40 = 600 mg/día ÷ 3 = 200 mg/toma
    expect(result?.value).toBe(200);
    expect(result?.unit).toBe("mg/toma");
  });

  it("peso negativo → null", () => {
    expect(ped.compute({ weight: -15, dailyDose: 40, doses: 3 })).toBeNull();
  });

  it("número de tomas faltante → null", () => {
    expect(ped.compute({ weight: 15, dailyDose: 40 })).toBeNull();
  });
});

describe("Goteo IV / Ritmo de infusión (multi-modo)", () => {
  const iv = calc("goteo-iv");

  it("modo macro: 1000 mL en 8 h con macrogotero 20 (constante 3) → 42 gtt/min", () => {
    // 1000 ÷ 8 = 125 mL/h ÷ 3 = 41.67 → 42
    const result = iv.compute({ mode: "macro", volume: 1000, time: 8, factor: "20" });
    expect(result?.value).toBe(42);
    expect(result?.unit).toBe("gtt/min");
    expect(result?.formula).toContain("÷ 3");
  });

  it("modo macro con 10 gtt/mL usa constante 6", () => {
    // 1200 ÷ 6 = 200 mL/h ÷ 6 = 33.33 → 33
    const result = iv.compute({ mode: "macro", volume: 1200, time: 6, factor: "10" });
    expect(result?.value).toBe(33);
    expect(result?.formula).toContain("÷ 6");
  });

  it("modo micro: µgtt/min = mL/h (100 mL en 1 h → 100 µgtt/min)", () => {
    const result = iv.compute({ mode: "micro", volume: 100, time: 1 });
    expect(result?.value).toBe(100);
    expect(result?.unit).toBe("µgtt/min");
  });

  it("modo macro sin factor → null", () => {
    expect(iv.compute({ mode: "macro", volume: 1000, time: 8 })).toBeNull();
  });

  it("modo mlh: 1000 mL en 8 h → 125 mL/h", () => {
    const result = iv.compute({ mode: "mlh", volume: 1000, time: 8 });
    expect(result?.value).toBe(125);
    expect(result?.unit).toBe("mL/h");
  });

  it("modo volume: 24 h × 14 gtt/min × constante 3 (factor 20) → 1008 mL", () => {
    // Fórmula clínica: Volumen = tiempo(h) × gotas/min × constante.
    const result = iv.compute({ mode: "volume", time: 24, drops: 14, factor: "20" });
    expect(result?.value).toBe(1008);
    expect(result?.unit).toBe("mL");
    expect(result?.formula).toContain("24 h × 14 gtt/min × 3");
  });

  it("modo volume sin factor → null", () => {
    expect(iv.compute({ mode: "volume", time: 24, drops: 14 })).toBeNull();
  });

  it("modo time: 500 mL a 14 gtt/min (factor 20, k=3) → 11.9 h = 11 h 54 min", () => {
    // 500 ÷ (14 × 3) = 11.90 h → 11 h 54 min.
    const result = iv.compute({ mode: "time", volume: 500, drops: 14, factor: "20" });
    expect(result?.value).toBe(11.9);
    expect(result?.unit).toBe("h");
    expect(result?.interpretation).toContain("11 h 54 min");
  });

  it("modo time: resultado en horas exactas se muestra sin minutos (6 h)", () => {
    // 252 ÷ (14 × 3) = 6 h exactas → "tarda 6 h." (sin la parte de minutos).
    const result = iv.compute({ mode: "time", volume: 252, drops: 14, factor: "20" });
    expect(result?.value).toBe(6);
    expect(result?.interpretation).toContain("tarda 6 h.");
  });

  it("modo time sin factor → null", () => {
    expect(iv.compute({ mode: "time", volume: 500, drops: 14 })).toBeNull();
  });

  it("sin modo seleccionado → null", () => {
    expect(iv.compute({ volume: 1000, time: 8 })).toBeNull();
  });

  it("tiempo cero → null (no Infinity)", () => {
    expect(iv.compute({ mode: "mlh", volume: 1000, time: 0 })).toBeNull();
  });
});

describe("Índice de ROX (HFNC)", () => {
  const r = calc("indice-rox");

  it("SpO₂ 96, FiO₂ 40%, FR 18 a 12 h → 13.33, bajo riesgo", () => {
    // (96 / 0.4) / 18 = 240 / 18 = 13.33
    const result = r.compute({ spo2: 96, fio2: 40, rr: 18, timepoint: "12" });
    expect(result?.value).toBe(13.33);
    expect(result?.interpretation).toContain("bajo riesgo");
    expect(result?.warning).toBeUndefined();
  });

  it("ROX bajo el umbral de 6 h (3.47) marca alto riesgo + warning", () => {
    // (88 / 0.9) / 32 = 97.78 / 32 = 3.06 (< 3.47)
    const result = r.compute({ spo2: 88, fio2: 90, rr: 32, timepoint: "6" });
    expect(result?.value).toBe(3.06);
    expect(result?.interpretation).toContain("ALTO riesgo");
    expect(result?.warning).toBeDefined();
  });

  it("usa SpO₂ (no PaO₂): FiO₂ se interpreta como porcentaje", () => {
    const result = r.compute({ spo2: 95, fio2: 50, rr: 22, timepoint: "2" });
    // (95 / 0.5) / 22 = 190 / 22 = 8.64
    expect(result?.value).toBe(8.64);
  });

  it("FC opcional añade el ROX-HR (Goh 2020) a la interpretación", () => {
    const result = r.compute({ spo2: 95, fio2: 50, rr: 22, timepoint: "2", hr: 110 });
    expect(result?.interpretation).toContain("ROX-HR");
  });

  it("sin momento de medición → null", () => {
    expect(r.compute({ spo2: 95, fio2: 50, rr: 22 })).toBeNull();
  });

  it("FR faltante → null", () => {
    expect(r.compute({ spo2: 95, fio2: 50, timepoint: "2" })).toBeNull();
  });
});

describe("Soluciones hipertónicas (preparación)", () => {
  const s = calc("soluciones-hipertonicas");

  it("salina al 3% en 1000 mL → ~109.9 mL de NaCl 20% + warning", () => {
    // 1000 × (3 − 0.9) / (20 − 0.9) = 2100 / 19.1 = 109.9
    const result = s.compute({ solution: "salina", target: 3, volume: 1000 });
    expect(result?.value).toBe(109.9);
    expect(result?.unit).toBe("mL");
    expect(result?.interpretation).toContain("NaCl 20%");
    expect(result?.warning).toContain("mielinólisis");
  });

  it("glucosa al 10% en 500 mL → 88.3 mL de Dextrosa 33.3%, sin warning", () => {
    // 500 × (10 − 5) / (33.3 − 5) = 2500 / 28.3 = 88.3
    const result = s.compute({ solution: "glucosa", target: 10, volume: 500 });
    expect(result?.value).toBe(88.3);
    expect(result?.warning).toBeUndefined();
  });

  it("glucosa > 12.5% genera warning de vía central", () => {
    const result = s.compute({ solution: "glucosa", target: 20, volume: 500 });
    expect(result?.warning).toContain("vía central");
  });

  it("salina con objetivo ≤ diluyente (0.9%) → null", () => {
    expect(s.compute({ solution: "salina", target: 0.9, volume: 1000 })).toBeNull();
  });

  it("salina con objetivo > concentrado (25% > 20%) → null", () => {
    expect(s.compute({ solution: "salina", target: 25, volume: 1000 })).toBeNull();
  });

  it("volumen faltante → null", () => {
    expect(s.compute({ solution: "salina", target: 3 })).toBeNull();
  });
});

describe("getCalculator", () => {
  it("id válido devuelve la calculadora", () => {
    expect(getCalculator("imc")?.id).toBe("imc");
  });

  it("id inválido devuelve undefined", () => {
    expect(getCalculator("no-existe")).toBeUndefined();
  });
});

describe("searchCalculators", () => {
  it("query vacío devuelve todas las calculadoras", () => {
    expect(searchCalculators("")).toHaveLength(CALCULATORS.length);
  });

  it("filtra por nombre (case-insensitive): 'IMC'", () => {
    const found = searchCalculators("imc");
    expect(found.some((c) => c.id === "imc")).toBe(true);
  });

  it("filtra por categoría: 'renal' encuentra Cockcroft-Gault", () => {
    const found = searchCalculators("renal");
    expect(found.some((c) => c.id === "aclaramiento-creatinina")).toBe(true);
  });

  it("término sin coincidencias devuelve lista vacía", () => {
    expect(searchCalculators("zzzzz")).toHaveLength(0);
  });
});
