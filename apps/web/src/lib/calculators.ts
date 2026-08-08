/**
 * Registro de calculadoras clínicas de Edubba (estilo MDCalc).
 *
 * Define el tipo `Calculator`, sus campos de entrada (con soporte de campos
 * condicionales vía `showWhen`) y un registro de calculadoras con fórmulas
 * validadas y citadas. Todo es client-side y puro:
 * cada `compute` recibe un mapa de valores y devuelve un resultado o `null`
 * cuando la entrada es inválida (nunca `NaN`).
 *
 * Diseño "Clinical Minimal". Herramienta de referencia educativa.
 */

/** Tipo de un campo de entrada de calculadora. */
export type CalculatorFieldType = "number" | "select";

/** Opción de un campo de tipo `select`. */
export interface CalculatorSelectOption {
  /** Valor interno de la opción (lo que recibe `compute`). */
  value: string;
  /** Etiqueta visible para el usuario. */
  label: string;
}

/**
 * Condición de visibilidad de un campo en función de otro campo `select`.
 *
 * Permite formularios con campos condicionales (p. ej. una calculadora con un
 * desplegable de "modo" que muestra distintos campos según la selección).
 */
export interface CalculatorFieldVisibility {
  /** Clave del campo `select` controlador del que depende la visibilidad. */
  field: string;
  /** Valores del controlador para los que este campo se muestra. */
  in: readonly string[];
}

/** Definición de un campo de entrada de una calculadora. */
export interface CalculatorField {
  /** Clave única del campo dentro de la calculadora. */
  key: string;
  /** Etiqueta visible (siempre se renderiza un `<label>`). */
  label: string;
  /** Unidad del campo (p. ej. "kg", "mg/dL"); vacía para `select`. */
  unit: string;
  /** Tipo de control de entrada. */
  type: CalculatorFieldType;
  /** Opciones disponibles cuando `type` es `select`. */
  options?: readonly CalculatorSelectOption[];
  /** Valor mínimo aceptado (sólo `number`). */
  min?: number;
  /** Valor máximo aceptado (sólo `number`). */
  max?: number;
  /** Paso del control numérico (sólo `number`). */
  step?: number;
  /** Texto de ayuda opcional bajo el campo. */
  help?: string;
  /**
   * Condición de visibilidad opcional. Si está presente, el campo sólo se
   * renderiza cuando el campo controlador tiene uno de los valores indicados.
   * Si se omite, el campo siempre es visible.
   */
  showWhen?: CalculatorFieldVisibility;
}

/** Resultado de una calculadora ya evaluada. */
export interface CalculatorResult {
  /** Valor numérico principal del resultado. */
  value: number;
  /** Unidad del valor principal (p. ej. "mg", "mL/min", "kg/m²"). */
  unit: string;
  /** Interpretación clínica del resultado (rango, categoría, etc.). */
  interpretation: string;
  /** Fórmula aplicada, en texto legible. */
  formula: string;
  /**
   * Advertencia de seguridad opcional, resaltada en la UI. Para resultados con
   * implicaciones críticas (vía central, riesgo de mielinólisis, predictor de
   * fracaso respiratorio, etc.).
   */
  warning?: string;
}

/**
 * Mapa de valores de entrada por clave de campo.
 *
 * Los campos `number` llegan como `number`; los `select` como `string`.
 * Un valor `undefined` representa un campo aún sin completar.
 */
export type CalculatorInputs = Readonly<Record<string, number | string | undefined>>;

/** Definición completa de una calculadora clínica. */
export interface Calculator {
  /** Identificador estable usado en la URL `/calculadoras/[id]`. */
  id: string;
  /** Nombre visible de la calculadora. */
  name: string;
  /** Descripción corta (una línea) para las cards. */
  description: string;
  /** Categoría clínica para agrupar y filtrar. */
  category: string;
  /** Fuente/referencia de la fórmula (se muestra en el detalle). */
  source: string;
  /** Campos de entrada en orden de presentación. */
  fields: readonly CalculatorField[];
  /**
   * Evalúa la calculadora con los valores dados.
   *
   * @param inputs valores actuales por clave de campo
   * @returns el resultado, o `null` si la entrada es incompleta/ inválida
   */
  compute: (inputs: CalculatorInputs) => CalculatorResult | null;
}

/**
 * Lee un campo numérico finito y positivo (o ≥ 0 según `allowZero`).
 *
 * Centraliza la validación para que ningún `compute` produzca `NaN`/`Infinity`.
 *
 * @param inputs mapa de entradas
 * @param key clave del campo a leer
 * @param allowZero si `true`, acepta el valor 0 (por defecto exige > 0)
 * @returns el número validado, o `null` si falta o es inválido
 */
function readNumber(
  inputs: CalculatorInputs,
  key: string,
  allowZero = false,
): number | null {
  const raw = inputs[key];
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return null;
  }
  if (allowZero ? raw < 0 : raw <= 0) {
    return null;
  }
  return raw;
}

/**
 * Lee un campo de tipo `select` (string no vacío).
 *
 * @param inputs mapa de entradas
 * @param key clave del campo a leer
 * @returns el valor seleccionado, o `null` si no hay selección
 */
function readSelect(inputs: CalculatorInputs, key: string): string | null {
  const raw = inputs[key];
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

/** Redondea a `decimals` decimales evitando errores de coma flotante. */
function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Convierte horas decimales a un texto "X h Y min" legible para el personal de
 * salud (evita presentar solo el decimal). Los minutos se redondean al entero.
 *
 * Ejemplos: 11.90 → "11 h 54 min"; 2.0 → "2 h"; 0.5 → "30 min".
 *
 * @param hours horas en decimal (no negativo)
 * @returns el tiempo formateado en horas y minutos
 */
function formatDecimalHours(hours: number): string {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/**
 * Calculadora: Dosis total por peso (mg/kg).
 *
 * Fórmula: dosis_total (mg) = peso (kg) × dosis (mg/kg).
 * Si se indica nº de tomas, la dosis por toma = dosis_total / nº tomas.
 *
 * Fuente: principio farmacológico estándar de dosificación ponderal
 * (Goodman & Gilman, Bases Farmacológicas de la Terapéutica).
 */
const weightDose: Calculator = {
  id: "dosis-por-peso",
  name: "Dosis por peso (mg/kg)",
  description: "Calcula la dosis total a partir del peso y la dosis en mg/kg.",
  category: "Dosificación",
  source:
    "Goodman & Gilman. Las Bases Farmacológicas de la Terapéutica — dosificación ponderal.",
  fields: [
    { key: "weight", label: "Peso", unit: "kg", type: "number", min: 0.5, max: 300, step: 0.1 },
    { key: "dose", label: "Dosis", unit: "mg/kg", type: "number", min: 0, max: 1000, step: 0.1 },
    {
      key: "divisions",
      label: "Número de tomas",
      unit: "tomas/día",
      type: "number",
      min: 1,
      max: 12,
      step: 1,
      help: "Opcional. Divide la dosis total en tomas iguales.",
    },
  ],
  compute(inputs) {
    const weight = readNumber(inputs, "weight");
    const dose = readNumber(inputs, "dose");
    if (weight === null || dose === null) {
      return null;
    }

    const total = weight * dose;
    const rawDivisions = inputs["divisions"];
    const divisions =
      typeof rawDivisions === "number" && Number.isFinite(rawDivisions) && rawDivisions >= 1
        ? Math.floor(rawDivisions)
        : 1;

    if (divisions > 1) {
      const perDose = total / divisions;
      return {
        value: round(perDose, 2),
        unit: "mg/toma",
        interpretation: `Dosis total: ${round(total, 2)} mg/día, repartida en ${divisions} tomas de ${round(perDose, 2)} mg.`,
        formula: `${weight} kg × ${dose} mg/kg = ${round(total, 2)} mg ÷ ${divisions} = ${round(perDose, 2)} mg/toma`,
      };
    }

    return {
      value: round(total, 2),
      unit: "mg",
      interpretation: `Dosis total a administrar: ${round(total, 2)} mg.`,
      formula: `${weight} kg × ${dose} mg/kg = ${round(total, 2)} mg`,
    };
  },
};

/**
 * Calculadora: Aclaramiento de creatinina (Cockcroft-Gault).
 *
 * Fórmula: CrCl (mL/min) = ((140 − edad) × peso) / (72 × Scr) × (0.85 si mujer).
 *   - edad en años, peso en kg, Scr (creatinina sérica) en mg/dL.
 *
 * Fuente: Cockcroft DW, Gault MH. Prediction of creatinine clearance from
 * serum creatinine. Nephron. 1976;16(1):31-41.
 */
const cockcroftGault: Calculator = {
  id: "aclaramiento-creatinina",
  name: "Aclaramiento de creatinina (Cockcroft-Gault)",
  description: "Estima la función renal (CrCl) a partir de edad, peso, creatinina y sexo.",
  category: "Función renal",
  source:
    "Cockcroft DW, Gault MH. Nephron. 1976;16(1):31-41. Prediction of creatinine clearance from serum creatinine.",
  fields: [
    { key: "age", label: "Edad", unit: "años", type: "number", min: 1, max: 120, step: 1 },
    { key: "weight", label: "Peso", unit: "kg", type: "number", min: 1, max: 300, step: 0.1 },
    {
      key: "creatinine",
      label: "Creatinina sérica",
      unit: "mg/dL",
      type: "number",
      min: 0.1,
      max: 20,
      step: 0.01,
    },
    {
      key: "sex",
      label: "Sexo",
      unit: "",
      type: "select",
      options: [
        { value: "male", label: "Hombre" },
        { value: "female", label: "Mujer" },
      ],
    },
  ],
  compute(inputs) {
    const age = readNumber(inputs, "age");
    const weight = readNumber(inputs, "weight");
    const creatinine = readNumber(inputs, "creatinine");
    const sex = readSelect(inputs, "sex");
    if (age === null || weight === null || creatinine === null || sex === null) {
      return null;
    }

    const sexFactor = sex === "female" ? 0.85 : 1;
    const crCl = ((140 - age) * weight) / (72 * creatinine) * sexFactor;

    // El numerador (140 − edad) puede ser ≤ 0 en edades extremas: no es válido.
    if (!Number.isFinite(crCl) || crCl <= 0) {
      return null;
    }

    const rounded = round(crCl, 1);

    // Interpretación por etapas de función renal (KDIGO orientativo sobre CrCl).
    let stage: string;
    if (rounded >= 90) {
      stage = "Función renal normal (≥ 90 mL/min).";
    } else if (rounded >= 60) {
      stage = "Insuficiencia renal leve (60-89 mL/min).";
    } else if (rounded >= 30) {
      stage = "Insuficiencia renal moderada (30-59 mL/min). Ajustar dosis renales.";
    } else if (rounded >= 15) {
      stage = "Insuficiencia renal grave (15-29 mL/min). Ajuste estricto de dosis.";
    } else {
      stage = "Fallo renal (< 15 mL/min). Considerar terapia de reemplazo renal.";
    }

    return {
      value: rounded,
      unit: "mL/min",
      interpretation: stage,
      formula: `((140 − ${age}) × ${weight}) ÷ (72 × ${creatinine})${sex === "female" ? " × 0.85" : ""} = ${rounded} mL/min`,
    };
  },
};

/**
 * Calculadora: Índice de Masa Corporal (IMC).
 *
 * Fórmula: IMC (kg/m²) = peso (kg) / talla (m)². La talla se ingresa en cm.
 *
 * Fuente: OMS — Clasificación internacional del estado nutricional del adulto
 * según el IMC (WHO. Obesity: preventing and managing the global epidemic. 2000).
 */
const bmi: Calculator = {
  id: "imc",
  name: "Índice de masa corporal (IMC)",
  description: "Calcula el IMC y su categoría a partir de peso y talla.",
  category: "Antropometría",
  source:
    "OMS. Clasificación del estado nutricional del adulto según el IMC (WHO Technical Report 894, 2000).",
  fields: [
    { key: "weight", label: "Peso", unit: "kg", type: "number", min: 1, max: 400, step: 0.1 },
    { key: "height", label: "Talla", unit: "cm", type: "number", min: 30, max: 250, step: 0.5 },
  ],
  compute(inputs) {
    const weight = readNumber(inputs, "weight");
    const heightCm = readNumber(inputs, "height");
    if (weight === null || heightCm === null) {
      return null;
    }

    const heightM = heightCm / 100;
    const value = weight / (heightM * heightM);
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }

    const rounded = round(value, 1);

    // Categorías OMS para adultos.
    let category: string;
    if (rounded < 18.5) {
      category = "Bajo peso (< 18.5).";
    } else if (rounded < 25) {
      category = "Peso normal (18.5-24.9).";
    } else if (rounded < 30) {
      category = "Sobrepeso (25-29.9).";
    } else if (rounded < 35) {
      category = "Obesidad grado I (30-34.9).";
    } else if (rounded < 40) {
      category = "Obesidad grado II (35-39.9).";
    } else {
      category = "Obesidad grado III (≥ 40).";
    }

    return {
      value: rounded,
      unit: "kg/m²",
      interpretation: category,
      formula: `${weight} kg ÷ (${round(heightM, 2)} m)² = ${rounded} kg/m²`,
    };
  },
};

/**
 * Calculadora: Dosis pediátrica por peso (mg/kg/día repartida en tomas).
 *
 * Fórmula:
 *   dosis_diaria (mg) = peso (kg) × dosis (mg/kg/día).
 *   dosis_por_toma (mg) = dosis_diaria / nº de tomas.
 *
 * Fuente: Nelson Textbook of Pediatrics — dosificación pediátrica por peso
 * corporal; práctica estándar de farmacología pediátrica.
 */
const pediatricDose: Calculator = {
  id: "dosis-pediatrica",
  name: "Dosis pediátrica por peso",
  description: "Reparte una dosis diaria (mg/kg/día) en tomas iguales según el peso.",
  category: "Pediatría",
  source:
    "Nelson Textbook of Pediatrics — dosificación pediátrica por peso corporal (mg/kg/día).",
  fields: [
    { key: "weight", label: "Peso del niño", unit: "kg", type: "number", min: 0.5, max: 80, step: 0.1 },
    {
      key: "dailyDose",
      label: "Dosis diaria",
      unit: "mg/kg/día",
      type: "number",
      min: 0,
      max: 500,
      step: 0.1,
    },
    {
      key: "doses",
      label: "Número de tomas",
      unit: "tomas/día",
      type: "number",
      min: 1,
      max: 12,
      step: 1,
    },
  ],
  compute(inputs) {
    const weight = readNumber(inputs, "weight");
    const dailyDose = readNumber(inputs, "dailyDose");
    const dosesRaw = readNumber(inputs, "doses");
    if (weight === null || dailyDose === null || dosesRaw === null) {
      return null;
    }

    const doses = Math.floor(dosesRaw);
    if (doses < 1) {
      return null;
    }

    const dailyTotal = weight * dailyDose;
    const perDose = dailyTotal / doses;

    return {
      value: round(perDose, 2),
      unit: "mg/toma",
      interpretation: `Dosis diaria total: ${round(dailyTotal, 2)} mg, en ${doses} tomas de ${round(perDose, 2)} mg cada una.`,
      formula: `${weight} kg × ${dailyDose} mg/kg/día = ${round(dailyTotal, 2)} mg/día ÷ ${doses} = ${round(perDose, 2)} mg/toma`,
    };
  },
};

/**
 * Calculadora: Superficie corporal (BSA) — fórmula de Mosteller.
 *
 * Fórmula: BSA (m²) = √(peso(kg) × talla(cm) / 3600).
 *
 * Fuente: Mosteller RD. Simplified calculation of body surface area.
 * N Engl J Med. 1987;317(17):1098.
 */
const bsaMosteller: Calculator = {
  id: "bsa-mosteller",
  name: "Superficie corporal (BSA — Mosteller)",
  description: "Calcula la superficie corporal en m² a partir de peso y talla (Mosteller).",
  category: "Antropometría",
  source: "Mosteller RD. N Engl J Med. 1987;317(17):1098.",
  fields: [
    { key: "weight", label: "Peso", unit: "kg", type: "number", min: 1, max: 300, step: 0.1 },
    { key: "height", label: "Talla", unit: "cm", type: "number", min: 30, max: 250, step: 0.5 },
  ],
  compute(inputs) {
    const weight = readNumber(inputs, "weight");
    const height = readNumber(inputs, "height");
    if (weight === null || height === null) return null;

    const bsa = Math.sqrt((weight * height) / 3600);
    if (!Number.isFinite(bsa) || bsa <= 0) return null;

    const value = round(bsa, 2);
    return {
      value,
      unit: "m²",
      interpretation: `Superficie corporal: ${value} m². Rango adulto típico: 1.5–2.0 m².`,
      formula: `√(${weight} kg × ${height} cm / 3600) = ${value} m²`,
    };
  },
};

/**
 * Calculadora: Peso ideal (IBW) — fórmula de Devine.
 *
 * Fórmula:
 *   Hombre: IBW (kg) = 50 + 0.9 × (talla(cm) − 152.4)
 *   Mujer:  IBW (kg) = 45.5 + 0.9 × (talla(cm) − 152.4)
 * Se aplica incluso si talla < 152.4 (puede resultar < base).
 *
 * Fuente: Devine BJ. Gentamicin therapy. Drug Intell Clin Pharm. 1974;8:650-655.
 */
const pesoIdealDevine: Calculator = {
  id: "peso-ideal-devine",
  name: "Peso ideal (Devine)",
  description: "Estima el peso ideal en kg según sexo y talla (Devine 1974).",
  category: "Antropometría",
  source: "Devine BJ. Drug Intell Clin Pharm. 1974;8:650-655.",
  fields: [
    {
      key: "sex",
      label: "Sexo",
      unit: "",
      type: "select",
      options: [
        { value: "male", label: "Hombre" },
        { value: "female", label: "Mujer" },
      ],
    },
    { key: "height", label: "Talla", unit: "cm", type: "number", min: 100, max: 250, step: 0.5 },
  ],
  compute(inputs) {
    const sex = readSelect(inputs, "sex");
    const height = readNumber(inputs, "height");
    if (sex === null || height === null) return null;

    const base = sex === "male" ? 50 : 45.5;
    const ibw = base + 0.9 * (height - 152.4);
    if (!Number.isFinite(ibw)) return null;

    const value = round(ibw, 1);
    return {
      value,
      unit: "kg",
      interpretation: `Peso ideal estimado: ${value} kg. Referencia para ajuste de dosis de fármacos con distribución en tejido magro.`,
      formula: `${base} + 0.9 × (${height} − 152.4) = ${value} kg`,
    };
  },
};

/**
 * Calculadora: Peso ajustado (AjBW) para obesidad.
 *
 * Utiliza el IBW de Devine como base.
 * Fórmula: AjBW (kg) = IBW + 0.4 × (peso_real − IBW).
 * Útil en obesidad (peso_real > 1.3 × IBW) para estimar volumen de distribución.
 *
 * Fuente: estándar farmacocinético de dosificación en obesidad
 * (Winter ME. Basic Clinical Pharmacokinetics, 5th ed.).
 */
const pesoAjustado: Calculator = {
  id: "peso-ajustado",
  name: "Peso ajustado (AjBW — obesidad)",
  description: "Calcula el peso ajustado para dosificación en pacientes obesos.",
  category: "Antropometría",
  source:
    "Winter ME. Basic Clinical Pharmacokinetics, 5th ed. — dosificación en obesidad (AjBW).",
  fields: [
    {
      key: "sex",
      label: "Sexo",
      unit: "",
      type: "select",
      options: [
        { value: "male", label: "Hombre" },
        { value: "female", label: "Mujer" },
      ],
    },
    { key: "height", label: "Talla", unit: "cm", type: "number", min: 100, max: 250, step: 0.5 },
    {
      key: "actualWeight",
      label: "Peso real",
      unit: "kg",
      type: "number",
      min: 1,
      max: 400,
      step: 0.1,
    },
  ],
  compute(inputs) {
    const sex = readSelect(inputs, "sex");
    const height = readNumber(inputs, "height");
    const actualWeight = readNumber(inputs, "actualWeight");
    if (sex === null || height === null || actualWeight === null) return null;

    const base = sex === "male" ? 50 : 45.5;
    const ibw = base + 0.9 * (height - 152.4);
    if (!Number.isFinite(ibw)) return null;

    const ajbw = ibw + 0.4 * (actualWeight - ibw);
    if (!Number.isFinite(ajbw) || ajbw <= 0) return null;

    const value = round(ajbw, 1);
    const ibwRounded = round(ibw, 1);
    return {
      value,
      unit: "kg",
      interpretation: `Peso ajustado: ${value} kg (IBW: ${ibwRounded} kg). Útil en obesidad para calcular dosis de aminoglucósidos, vancomicina y otros fármacos hidrófilos.`,
      formula: `IBW(${ibwRounded}) + 0.4 × (${actualWeight} − ${ibwRounded}) = ${value} kg`,
    };
  },
};

/**
 * Calculadora: Tasa de filtración glomerular — CKD-EPI 2021 (sin raza).
 *
 * Fórmula CKD-EPI 2021:
 *   TFG = 142 × min(Scr/κ, 1)^α × max(Scr/κ, 1)^(−1.200)
 *         × 0.9938^edad × (1.012 si mujer)
 *   κ: 0.7 (mujer) / 0.9 (hombre)
 *   α: −0.241 (mujer) / −0.302 (hombre)
 *
 * Fuente: Inker LA et al. N Engl J Med. 2021;385(19):1737-1749.
 */
const tfgCkdEpi: Calculator = {
  id: "tfg-ckd-epi",
  name: "TFG CKD-EPI 2021 (sin raza)",
  description: "Estima la tasa de filtración glomerular según CKD-EPI 2021 sin factor racial.",
  category: "Función renal",
  source: "Inker LA et al. N Engl J Med. 2021;385(19):1737-1749.",
  fields: [
    {
      key: "sex",
      label: "Sexo",
      unit: "",
      type: "select",
      options: [
        { value: "male", label: "Hombre" },
        { value: "female", label: "Mujer" },
      ],
    },
    { key: "age", label: "Edad", unit: "años", type: "number", min: 18, max: 120, step: 1 },
    {
      key: "creatinine",
      label: "Creatinina sérica",
      unit: "mg/dL",
      type: "number",
      min: 0.1,
      max: 30,
      step: 0.01,
    },
  ],
  compute(inputs) {
    const sex = readSelect(inputs, "sex");
    const age = readNumber(inputs, "age");
    const creatinine = readNumber(inputs, "creatinine");
    if (sex === null || age === null || creatinine === null) return null;

    const kappa = sex === "female" ? 0.7 : 0.9;
    const alpha = sex === "female" ? -0.241 : -0.302;
    const sexFactor = sex === "female" ? 1.012 : 1.0;
    const ratio = creatinine / kappa;

    const tfg =
      142 *
      Math.pow(Math.min(ratio, 1), alpha) *
      Math.pow(Math.max(ratio, 1), -1.2) *
      Math.pow(0.9938, age) *
      sexFactor;

    if (!Number.isFinite(tfg) || tfg <= 0) return null;

    const value = round(tfg, 0);

    // Estadios KDIGO G1–G5 basados en TFG
    let stage: string;
    if (value >= 90) {
      stage = "G1 — Normal o alta (≥ 90 mL/min/1.73m²). Daño renal con TFG normal.";
    } else if (value >= 60) {
      stage = "G2 — Levemente disminuida (60–89). Daño renal con leve reducción.";
    } else if (value >= 45) {
      stage = "G3a — Leve a moderadamente disminuida (45–59).";
    } else if (value >= 30) {
      stage = "G3b — Moderada a gravemente disminuida (30–44). Ajustar dosis.";
    } else if (value >= 15) {
      stage = "G4 — Gravemente disminuida (15–29). Preparar terapia de reemplazo.";
    } else {
      stage = "G5 — Fallo renal (< 15). Diálisis o trasplante.";
    }

    return {
      value,
      unit: "mL/min/1.73m²",
      interpretation: stage,
      formula: `CKD-EPI 2021: 142 × min(${creatinine}/${kappa},1)^${alpha} × max(${creatinine}/${kappa},1)^-1.2 × 0.9938^${age}${sex === "female" ? " × 1.012" : ""} = ${value} mL/min/1.73m²`,
    };
  },
};

/**
 * Calculadora: Anion gap.
 *
 * Fórmula: AG (mEq/L) = Na⁺ − (Cl⁻ + HCO₃⁻).
 * Valor normal: 8–12 mEq/L. Elevado indica acidosis metabólica de AG aumentado.
 *
 * Fuente: Emmett M, Narins RG. Clinical use of the anion gap.
 * Medicine (Baltimore). 1977;56(1):38-54.
 */
const anionGap: Calculator = {
  id: "anion-gap",
  name: "Anion gap",
  description: "Calcula el anion gap sérico para diagnóstico de acidosis metabólica.",
  category: "Laboratorio",
  source:
    "Emmett M, Narins RG. Medicine (Baltimore). 1977;56(1):38-54. — uso clínico del anion gap.",
  fields: [
    {
      key: "sodium",
      label: "Sodio (Na⁺)",
      unit: "mEq/L",
      type: "number",
      min: 100,
      max: 180,
      step: 1,
    },
    {
      key: "chloride",
      label: "Cloruro (Cl⁻)",
      unit: "mEq/L",
      type: "number",
      min: 60,
      max: 140,
      step: 1,
    },
    {
      key: "bicarbonate",
      label: "Bicarbonato (HCO₃⁻)",
      unit: "mEq/L",
      type: "number",
      min: 1,
      max: 50,
      step: 1,
    },
  ],
  compute(inputs) {
    const sodium = readNumber(inputs, "sodium");
    const chloride = readNumber(inputs, "chloride");
    const bicarbonate = readNumber(inputs, "bicarbonate");
    if (sodium === null || chloride === null || bicarbonate === null) return null;

    const ag = sodium - (chloride + bicarbonate);
    if (!Number.isFinite(ag)) return null;

    const value = round(ag, 1);

    let interpretation: string;
    if (value <= 12) {
      interpretation = `Anion gap normal (${value} mEq/L, referencia 8–12). Sin acidosis de AG aumentado.`;
    } else {
      interpretation = `Anion gap elevado (${value} mEq/L > 12). Compatible con acidosis metabólica de AG aumentado (MUDPILES).`;
    }

    return {
      value,
      unit: "mEq/L",
      interpretation,
      formula: `${sodium} − (${chloride} + ${bicarbonate}) = ${value} mEq/L`,
    };
  },
};

/**
 * Calculadora: Sodio corregido por hiperglucemia.
 *
 * Fórmula: Na_corr (mEq/L) = Na_medido + 1.6 × ((glucosa − 100) / 100).
 * La corrección se aplica sólo cuando glucosa > 100 mg/dL.
 *
 * Fuente: Katz MA. N Engl J Med. 1973;289(16):843-844.
 */
const sodioCorregido: Calculator = {
  id: "sodio-corregido",
  name: "Sodio corregido (hiperglucemia)",
  description: "Corrige el sodio medido en presencia de hiperglucemia.",
  category: "Laboratorio",
  source: "Katz MA. N Engl J Med. 1973;289(16):843-844.",
  fields: [
    {
      key: "sodium",
      label: "Sodio medido",
      unit: "mEq/L",
      type: "number",
      min: 100,
      max: 180,
      step: 1,
    },
    {
      key: "glucose",
      label: "Glucosa",
      unit: "mg/dL",
      type: "number",
      min: 1,
      max: 2000,
      step: 1,
    },
  ],
  compute(inputs) {
    const sodium = readNumber(inputs, "sodium");
    const glucose = readNumber(inputs, "glucose");
    if (sodium === null || glucose === null) return null;

    // La corrección sólo aplica si glucosa > 100 mg/dL
    const correction = glucose > 100 ? 1.6 * ((glucose - 100) / 100) : 0;
    const naCorr = sodium + correction;
    if (!Number.isFinite(naCorr)) return null;

    const value = round(naCorr, 1);
    return {
      value,
      unit: "mEq/L",
      interpretation:
        correction === 0
          ? `Glucosa ≤ 100 mg/dL, sin corrección necesaria. Na = ${value} mEq/L.`
          : `Sodio corregido: ${value} mEq/L (corrección +${round(correction, 1)} mEq/L por glucosa de ${glucose} mg/dL).`,
      formula:
        correction === 0
          ? `Na_corr = ${sodium} mEq/L (sin corrección)`
          : `${sodium} + 1.6 × ((${glucose} − 100) / 100) = ${value} mEq/L`,
    };
  },
};

/**
 * Calculadora: Calcio corregido por albúmina.
 *
 * Fórmula: Ca_corr (mg/dL) = Ca_total + 0.8 × (4.0 − albúmina).
 * Referencia de albúmina normal: 4.0 g/dL.
 *
 * Fuente: Payne RB et al. Br Med J. 1973;4(5893):643-646.
 */
const calcioCorregido: Calculator = {
  id: "calcio-corregido",
  name: "Calcio corregido (albúmina)",
  description: "Corrige el calcio total según el nivel de albúmina sérica.",
  category: "Laboratorio",
  source: "Payne RB et al. Br Med J. 1973;4(5893):643-646.",
  fields: [
    {
      key: "calcium",
      label: "Calcio total",
      unit: "mg/dL",
      type: "number",
      min: 1,
      max: 20,
      step: 0.1,
    },
    {
      key: "albumin",
      label: "Albúmina",
      unit: "g/dL",
      type: "number",
      min: 0.1,
      max: 6,
      step: 0.1,
    },
  ],
  compute(inputs) {
    const calcium = readNumber(inputs, "calcium");
    const albumin = readNumber(inputs, "albumin");
    if (calcium === null || albumin === null) return null;

    const caCorr = calcium + 0.8 * (4.0 - albumin);
    if (!Number.isFinite(caCorr) || caCorr <= 0) return null;

    const value = round(caCorr, 2);

    let interpretation: string;
    if (value < 8.5) {
      interpretation = `Hipocalcemia corregida: ${value} mg/dL (< 8.5 mg/dL).`;
    } else if (value <= 10.5) {
      interpretation = `Calcio corregido normal: ${value} mg/dL (8.5–10.5 mg/dL).`;
    } else {
      interpretation = `Hipercalcemia corregida: ${value} mg/dL (> 10.5 mg/dL).`;
    }

    return {
      value,
      unit: "mg/dL",
      interpretation,
      formula: `${calcium} + 0.8 × (4.0 − ${albumin}) = ${value} mg/dL`,
    };
  },
};

/**
 * Calculadora: Goteo IV / Ritmo de infusión (multi-modo).
 *
 * Fusiona el cálculo de goteo y de ritmo en una sola herramienta con un
 * desplegable de modo que decide qué variable se despeja y qué campos se
 * muestran (campos condicionales vía `showWhen`):
 *   - macro  → gtt/min  = (mL/h) ÷ (60/factor)   [macrogotero 10/15/20 gtt/mL]
 *   - micro  → µgtt/min = mL/h                    [microgotero 60 gtt/mL]
 *   - mlh    → mL/h      = volumen(mL) / tiempo(h)
 *   - volume → mL        = ritmo(mL/h) × tiempo(h)
 *   - time   → h         = volumen(mL) / ritmo(mL/h)
 *
 * REGLA DE LA CONSTANTE (macrogotero): gtt/min = (mL/h) ÷ k, donde k = 60/factor.
 * Para el equipo estándar de 20 gtt/mL → k = 3 ("regla del 3"); 15 gtt/mL → k = 4;
 * 10 gtt/mL → k = 6. Es matemáticamente equivalente a volumen × factor / minutos,
 * pero se presenta con la constante que el personal de enfermería usa a pie de cama.
 *
 * MICROGOTERO: con 60 gtt/mL, µgtt/min = mL/h (regla clásica del microgoteo).
 *
 * El tiempo se ingresa en horas (NO se usa el erróneo `× 0.6` de algunos apuntes;
 * la conversión a minutos es `× 60`).
 *
 * Fuente: Brunner & Suddarth. Enfermería Médico-Quirúrgica, 13ª ed. — cálculo
 * de goteo y ritmo de infusión IV.
 */
const goteoIV: Calculator = {
  id: "goteo-iv",
  name: "Goteo IV / Ritmo de infusión",
  description:
    "Calcula goteo macro (gtt/min), microgoteo (µgtt/min), ritmo (mL/h), y el volumen total o el tiempo de infusión a partir de las gotas/min y la constante del equipo.",
  category: "Infusión",
  source:
    "Brunner & Suddarth. Enfermería Médico-Quirúrgica — cálculo de goteo. Volumen = tiempo(h) × gotas/min × constante; Tiempo(h) = volumen ÷ (gotas/min × constante). Constante = 60 ÷ factor de goteo (20 gtt/mL → 3; 15 → 4; 10 → 6).",
  fields: [
    {
      key: "mode",
      label: "¿Qué deseas calcular?",
      unit: "",
      type: "select",
      options: [
        { value: "macro", label: "Goteo macrogotero (gtt/min)" },
        { value: "micro", label: "Microgoteo (µgtt/min)" },
        { value: "mlh", label: "Ritmo de infusión (mL/h)" },
        { value: "volume", label: "Volumen total (mL)" },
        { value: "time", label: "Tiempo de infusión (h)" },
      ],
    },
    {
      key: "volume",
      label: "Volumen a infundir",
      unit: "mL",
      type: "number",
      min: 1,
      max: 10000,
      step: 1,
      showWhen: { field: "mode", in: ["macro", "micro", "mlh", "time"] },
    },
    {
      key: "time",
      label: "Tiempo de infusión",
      unit: "horas",
      type: "number",
      min: 0.01,
      max: 72,
      step: 0.1,
      showWhen: { field: "mode", in: ["macro", "micro", "mlh", "volume"] },
    },
    {
      key: "drops",
      label: "Número de gotas",
      unit: "gtt/min",
      type: "number",
      min: 1,
      max: 300,
      step: 1,
      help: "Gotas por minuto que caen en la cámara del equipo.",
      showWhen: { field: "mode", in: ["volume", "time"] },
    },
    {
      key: "factor",
      label: "Factor de goteo (equipo)",
      unit: "",
      type: "select",
      options: [
        { value: "10", label: "Macrogotero 10 gtt/mL (constante 6)" },
        { value: "15", label: "Macrogotero 15 gtt/mL (constante 4)" },
        { value: "20", label: "Macrogotero 20 gtt/mL (constante 3)" },
      ],
      help: "El estándar en Perú es 20 gtt/mL (regla del 3).",
      showWhen: { field: "mode", in: ["macro", "volume", "time"] },
    },
  ],
  compute(inputs) {
    const mode = readSelect(inputs, "mode");
    if (mode === null) return null;

    if (mode === "macro") {
      const volume = readNumber(inputs, "volume");
      const time = readNumber(inputs, "time");
      const factorStr = readSelect(inputs, "factor");
      if (volume === null || time === null || factorStr === null) return null;

      const factor = parseInt(factorStr, 10);
      if (!Number.isFinite(factor) || factor <= 0) return null;

      // Ritmo en mL/h (sin redondear) y constante k = 60/factor (3, 4 o 6).
      const mlPerHour = volume / time;
      const k = 60 / factor;
      const rate = mlPerHour / k;
      if (!Number.isFinite(rate) || rate <= 0) return null;

      const value = round(rate, 0);
      const mlhDisplay = round(mlPerHour, 1);
      return {
        value,
        unit: "gtt/min",
        interpretation: `Gotear a ${value} gotas por minuto con macrogotero de ${factor} gtt/mL (constante ${k}).`,
        formula: `${volume} mL ÷ ${time} h = ${mlhDisplay} mL/h ÷ ${k} = ${value} gtt/min`,
      };
    }

    if (mode === "micro") {
      const volume = readNumber(inputs, "volume");
      const time = readNumber(inputs, "time");
      if (volume === null || time === null) return null;

      // Microgotero 60 gtt/mL: µgtt/min = mL/h.
      const rate = volume / time;
      if (!Number.isFinite(rate) || rate <= 0) return null;

      const value = round(rate, 0);
      return {
        value,
        unit: "µgtt/min",
        interpretation: `Gotear a ${value} microgotas por minuto con microgotero de 60 gtt/mL (µgtt/min = mL/h).`,
        formula: `${volume} mL ÷ ${time} h = ${value} µgtt/min`,
      };
    }

    if (mode === "mlh") {
      const volume = readNumber(inputs, "volume");
      const time = readNumber(inputs, "time");
      if (volume === null || time === null) return null;

      const rate = volume / time;
      if (!Number.isFinite(rate) || rate <= 0) return null;

      const value = round(rate, 1);
      return {
        value,
        unit: "mL/h",
        interpretation: `Programar bomba a ${value} mL/h para infundir ${volume} mL en ${time} h.`,
        formula: `${volume} mL ÷ ${time} h = ${value} mL/h`,
      };
    }

    if (mode === "volume") {
      // Volumen = tiempo(h) × gotas/min × constante. Constante k = 60 / factor.
      const time = readNumber(inputs, "time");
      const drops = readNumber(inputs, "drops");
      const factorStr = readSelect(inputs, "factor");
      if (time === null || drops === null || factorStr === null) return null;

      const factor = parseInt(factorStr, 10);
      if (!Number.isFinite(factor) || factor <= 0) return null;

      const k = 60 / factor;
      const volume = time * drops * k;
      if (!Number.isFinite(volume) || volume <= 0) return null;

      const value = round(volume, 0);
      return {
        value,
        unit: "mL",
        interpretation: `A ${drops} gotas/min durante ${time} h se infunden ${value} mL en total (constante ${k}).`,
        formula: `${time} h × ${drops} gtt/min × ${k} = ${value} mL`,
      };
    }

    // mode === "time": Tiempo(h) = volumen ÷ (gotas/min × constante).
    // El resultado en horas decimales se muestra como "X h Y min".
    const volume = readNumber(inputs, "volume");
    const drops = readNumber(inputs, "drops");
    const factorStr = readSelect(inputs, "factor");
    if (volume === null || drops === null || factorStr === null) return null;

    const factor = parseInt(factorStr, 10);
    if (!Number.isFinite(factor) || factor <= 0) return null;

    const k = 60 / factor;
    const denominator = drops * k;
    if (denominator <= 0) return null;

    const hours = volume / denominator;
    if (!Number.isFinite(hours) || hours <= 0) return null;

    const value = round(hours, 2);
    const hm = formatDecimalHours(hours);
    return {
      value,
      unit: "h",
      interpretation: `Infundir ${volume} mL a ${drops} gotas/min (constante ${k}) tarda ${hm}.`,
      formula: `${volume} mL ÷ (${drops} gtt/min × ${k}) = ${value} h → ${hm}`,
    };
  },
};

/**
 * Calculadora: Índice de ROX — predicción de éxito/fracaso de la cánula nasal
 * de alto flujo (HFNC).
 *
 * Fórmula (Roca 2019): ROX = (SpO₂ / FiO₂) / FR, con SpO₂ en %, FiO₂ como
 * fracción (0.21–1.0) y FR en respiraciones/min. Se ingresa la FiO₂ en % y se
 * convierte a fracción internamente. IMPORTANTE: usa SpO₂ (pulsioximetría),
 * NO PaO₂/mmHg.
 *
 * Umbrales de Roca 2019 por momento de medición (predictores de FRACASO):
 * < 2.85 a las 2 h, < 3.47 a las 6 h, < 3.85 a las 12 h. Un ROX ≥ 4.88 en esos
 * momentos predice ÉXITO de la HFNC.
 *
 * ROX-HR (Goh 2020, opcional con FC): ROX-HR = (ROX / FC) × 100. Tiene umbrales
 * PROPIOS (> 6.80 a las 10 h no post-extubación; > 8.00 post-extubación) que NO
 * coinciden con los de Roca, por lo que no se les aplica la clasificación
 * anterior.
 *
 * Fuente: Roca O et al. Am J Respir Crit Care Med. 2019;199(11):1368-1376.
 * ROX-HR: Goh KJ et al. J Intensive Care. 2020;8:41.
 */
const rox: Calculator = {
  id: "indice-rox",
  name: "Índice de ROX (HFNC)",
  description:
    "Predice el éxito o fracaso de la cánula nasal de alto flujo: (SpO₂/FiO₂) ÷ FR.",
  category: "Cuidados respiratorios",
  source:
    "Roca O et al. Am J Respir Crit Care Med. 2019;199(11):1368-1376. ROX-HR: Goh KJ et al. J Intensive Care. 2020;8:41.",
  fields: [
    {
      key: "spo2",
      label: "SpO₂",
      unit: "%",
      type: "number",
      min: 1,
      max: 100,
      step: 1,
      help: "Saturación por pulsioximetría (NO PaO₂).",
    },
    {
      key: "fio2",
      label: "FiO₂",
      unit: "%",
      type: "number",
      min: 21,
      max: 100,
      step: 1,
      help: "Fracción inspirada de O₂ en porcentaje (ej. 50 para 0.5).",
    },
    {
      key: "rr",
      label: "Frecuencia respiratoria",
      unit: "rpm",
      type: "number",
      min: 1,
      max: 80,
      step: 1,
    },
    {
      key: "timepoint",
      label: "Momento de medición",
      unit: "",
      type: "select",
      options: [
        { value: "2", label: "2 h de HFNC" },
        { value: "6", label: "6 h de HFNC" },
        { value: "12", label: "12 h de HFNC" },
      ],
      help: "Define el umbral de fracaso de Roca 2019.",
    },
    {
      key: "hr",
      label: "Frecuencia cardíaca",
      unit: "lpm",
      type: "number",
      min: 20,
      max: 250,
      step: 1,
      help: "Opcional. Calcula además el ROX-HR (Goh 2020), de umbrales propios.",
    },
  ],
  compute(inputs) {
    const spo2 = readNumber(inputs, "spo2");
    const fio2 = readNumber(inputs, "fio2");
    const rr = readNumber(inputs, "rr");
    const timepoint = readSelect(inputs, "timepoint");
    if (spo2 === null || fio2 === null || rr === null || timepoint === null) {
      return null;
    }

    // FiO₂ ingresada en %, se usa como fracción en el cociente SpO₂/FiO₂.
    const fio2Frac = fio2 / 100;
    const roxIndex = spo2 / fio2Frac / rr;
    if (!Number.isFinite(roxIndex) || roxIndex <= 0) return null;

    const value = round(roxIndex, 2);
    const failThreshold = timepoint === "2" ? 2.85 : timepoint === "6" ? 3.47 : 3.85;

    let interpretation: string;
    let warning: string | undefined;
    if (value >= 4.88) {
      interpretation = `ROX ${value} ≥ 4.88 a las ${timepoint} h: bajo riesgo de fracaso de HFNC. Mantener y reevaluar.`;
    } else if (value < failThreshold) {
      interpretation = `ROX ${value} < ${failThreshold} a las ${timepoint} h: ALTO riesgo de fracaso de HFNC. Valorar escalada/intubación precoz.`;
      warning =
        "Predictor de fracaso de cánula de alto flujo: no demorar la decisión de intubar si la clínica lo exige.";
    } else {
      interpretation = `ROX ${value} (entre ${failThreshold} y 4.88) a las ${timepoint} h: zona indeterminada. Repetir la medición y vigilar estrechamente.`;
    }

    // ROX-HR (Goh 2020): opcional, con FC. Umbrales propios, NO los de Roca.
    const hr = readNumber(inputs, "hr");
    if (hr !== null) {
      const roxHr = round((roxIndex / hr) * 100, 2);
      interpretation += ` ROX-HR (Goh 2020) = ${roxHr}: usa umbrales propios (> 6.80 a 10 h; > 8.00 post-extubación), distintos de los de Roca.`;
    }

    return {
      value,
      unit: "",
      interpretation,
      formula: `(SpO₂ ${spo2}% ÷ FiO₂ ${fio2Frac}) ÷ FR ${rr} = ${value}`,
      warning,
    };
  },
};

/**
 * Calculadora: Soluciones hipertónicas (preparación por balance de masa).
 *
 * Despeja el volumen de solución concentrada y de diluyente necesarios para
 * obtener un volumen final a una concentración objetivo:
 *   V_conc = V_final × (C_objetivo − C_diluyente) / (C_conc − C_diluyente)
 *   V_diluyente = V_final − V_conc
 *
 * Pares de soluciones (estándar Perú):
 *   - Salina:  NaCl 0.9% (diluyente) + NaCl 20% (concentrado). Objetivo > 0.9 y ≤ 20%.
 *   - Glucosa: Dextrosa 5% (diluyente) + Dextrosa 33.3% (concentrado). Objetivo > 5 y ≤ 33.3%.
 *
 * Disclaimers de seguridad: salina ≥ 3% conlleva riesgo de mielinólisis y debe
 * ir por vía central; glucosa > 12.5% es hiperosmolar y requiere vía central.
 *
 * Fuente: balance de masa (C₁V₁ + C₂V₂ = C_f·V_f). Presentaciones NaCl 20% y
 * Dextrosa 33.3% (Perú).
 */
const solucionesHipertonicas: Calculator = {
  id: "soluciones-hipertonicas",
  name: "Soluciones hipertónicas (preparación)",
  description:
    "Calcula el volumen de concentrado y de diluyente para preparar una solución salina o glucosada hipertónica.",
  category: "Infusión",
  source:
    "Balance de masa (C₁V₁ + C₂V₂ = C_f·V_f). Presentaciones NaCl 20% y Dextrosa 33.3% (Perú).",
  fields: [
    {
      key: "solution",
      label: "Tipo de solución",
      unit: "",
      type: "select",
      options: [
        { value: "salina", label: "Salina (NaCl 0.9% + NaCl 20%)" },
        { value: "glucosa", label: "Glucosada (Dextrosa 5% + Dextrosa 33.3%)" },
      ],
    },
    {
      key: "target",
      label: "Concentración objetivo",
      unit: "%",
      type: "number",
      min: 0.9,
      max: 33.3,
      step: 0.1,
      help: "Salina: > 0.9 y ≤ 20%. Glucosa: > 5 y ≤ 33.3%.",
    },
    {
      key: "volume",
      label: "Volumen final",
      unit: "mL",
      type: "number",
      min: 1,
      max: 5000,
      step: 1,
    },
  ],
  compute(inputs) {
    const solution = readSelect(inputs, "solution");
    const target = readNumber(inputs, "target");
    const volume = readNumber(inputs, "volume");
    if (solution === null || target === null || volume === null) return null;

    const diluentC = solution === "salina" ? 0.9 : 5;
    const concentC = solution === "salina" ? 20 : 33.3;
    const concentName = solution === "salina" ? "NaCl 20%" : "Dextrosa 33.3%";
    const diluentName = solution === "salina" ? "NaCl 0.9%" : "Dextrosa 5%";

    // El objetivo debe estar estrictamente por encima del diluyente y no superar
    // al concentrado; fuera de ese rango la mezcla es imposible con esas soluciones.
    if (target <= diluentC || target > concentC) return null;

    const vConc = (volume * (target - diluentC)) / (concentC - diluentC);
    const vDiluent = volume - vConc;
    if (
      !Number.isFinite(vConc) ||
      !Number.isFinite(vDiluent) ||
      vConc < 0 ||
      vDiluent < 0
    ) {
      return null;
    }

    const vConcR = round(vConc, 1);
    const vDiluentR = round(vDiluent, 1);

    let warning: string | undefined;
    if (solution === "salina" && target >= 3) {
      warning =
        "Salina ≥ 3%: riesgo de mielinólisis pontina por corrección rápida de la natremia. Administrar por vía central y controlar el sodio sérico de forma estricta.";
    } else if (solution === "glucosa" && target > 12.5) {
      warning =
        "Dextrosa > 12.5%: solución hiperosmolar. Administrar por vía central para evitar flebitis/esclerosis venosa.";
    }

    return {
      value: vConcR,
      unit: "mL",
      interpretation: `Para ${volume} mL al ${target}%: mezclar ${vConcR} mL de ${concentName} + ${vDiluentR} mL de ${diluentName}.`,
      formula: `V(${concentName}) = ${volume} × (${target} − ${diluentC}) ÷ (${concentC} − ${diluentC}) = ${vConcR} mL; diluyente ${diluentName} = ${vDiluentR} mL`,
      warning,
    };
  },
};

/**
 * Calculadora: Líquidos de mantenimiento — Holliday-Segar.
 *
 * Fórmula (mL/día):
 *   Primeros 10 kg: 100 mL/kg
 *   10–20 kg: 50 mL/kg adicional
 *   > 20 kg: 20 mL/kg adicional
 * Equivale a la regla 4-2-1 (mL/h) para infusión continua.
 *
 * Fuente: Holliday MA, Segar WE. Pediatrics. 1957;19(5):823-832.
 */
const hollidaySegar: Calculator = {
  id: "holliday-segar",
  name: "Líquidos de mantenimiento (Holliday-Segar)",
  description: "Calcula los líquidos de mantenimiento diarios en pediatría (regla 100-50-20).",
  category: "Pediatría",
  source: "Holliday MA, Segar WE. Pediatrics. 1957;19(5):823-832.",
  fields: [
    { key: "weight", label: "Peso", unit: "kg", type: "number", min: 0.5, max: 80, step: 0.1 },
  ],
  compute(inputs) {
    const weight = readNumber(inputs, "weight");
    if (weight === null) return null;

    let mLPerDay: number;
    if (weight <= 10) {
      mLPerDay = weight * 100;
    } else if (weight <= 20) {
      mLPerDay = 1000 + (weight - 10) * 50;
    } else {
      mLPerDay = 1500 + (weight - 20) * 20;
    }

    if (!Number.isFinite(mLPerDay) || mLPerDay <= 0) return null;

    const mLPerHour = round(mLPerDay / 24, 1);
    const value = round(mLPerDay, 0);

    return {
      value,
      unit: "mL/día",
      interpretation: `Mantenimiento: ${value} mL/día (${mLPerHour} mL/h). Regla 4-2-1: 4 mL/kg/h (primeros 10 kg) + 2 mL/kg/h (10–20 kg) + 1 mL/kg/h (> 20 kg).`,
      formula: `Holliday-Segar para ${weight} kg = ${value} mL/día ÷ 24 = ${mLPerHour} mL/h`,
    };
  },
};

// ─── Opciones reutilizables para campos Sí/No ────────────────────────────────
const siNoOptions = [
  { value: "si", label: "Sí" },
  { value: "no", label: "No" },
] as const;

/**
 * Suma 1 si el select tiene valor "si", 0 si "no", null si no se ha elegido.
 *
 * @param inputs mapa de entradas
 * @param key clave del campo select Sí/No
 * @returns 1, 0, o null si falta la selección
 */
function readSiNo(inputs: CalculatorInputs, key: string): number | null {
  const val = readSelect(inputs, key);
  if (val === null) return null;
  return val === "si" ? 1 : 0;
}

/**
 * Calculadora: CHA₂DS₂-VASc — riesgo de ACV en FA.
 *
 * Puntuación (máximo 9):
 *   ICC/disfunción VI (1), HTA (1), Diabetes (1),
 *   ACV/AIT/tromboembolia previa (2), Enfermedad vascular (1), Sexo femenino (1).
 *   Edad: ≥ 75 (2), 65–74 (1), < 65 (0).
 *
 * Fuente: Lip GYH et al. Chest. 2010;137(2):263-272.
 */
const cha2ds2vasc: Calculator = {
  id: "cha2ds2-vasc",
  name: "CHA₂DS₂-VASc",
  description:
    "Estima el riesgo anual de ACV en fibrilación auricular para guiar anticoagulación.",
  category: "Scores clínicos",
  source: "Lip GYH et al. Chest. 2010;137(2):263-272.",
  fields: [
    {
      key: "icc",
      label: "ICC o disfunción ventricular izquierda",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "hta",
      label: "HTA",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "age",
      label: "Edad",
      unit: "",
      type: "select",
      options: [
        { value: "2", label: "≥ 75 años (2 pts)" },
        { value: "1", label: "65–74 años (1 pt)" },
        { value: "0", label: "< 65 años (0 pts)" },
      ],
    },
    {
      key: "diabetes",
      label: "Diabetes mellitus",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "stroke",
      label: "ACV / AIT / tromboembolia previa",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "2 puntos",
    },
    {
      key: "vascular",
      label: "Enfermedad vascular (IAM, arteriosclerosis, placa aórtica)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "female",
      label: "Sexo femenino",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
  ],
  compute(inputs) {
    const icc = readSiNo(inputs, "icc");
    const hta = readSiNo(inputs, "hta");
    const ageStr = readSelect(inputs, "age");
    const diabetes = readSiNo(inputs, "diabetes");
    const stroke = readSiNo(inputs, "stroke");
    const vascular = readSiNo(inputs, "vascular");
    const female = readSiNo(inputs, "female");

    if (
      icc === null ||
      hta === null ||
      ageStr === null ||
      diabetes === null ||
      stroke === null ||
      vascular === null ||
      female === null
    ) {
      return null;
    }

    const agePts = parseInt(ageStr, 10);
    if (!Number.isFinite(agePts)) return null;

    // ACV/AIT/tromboembolia previa vale 2 puntos
    const strokePts = stroke === 1 ? 2 : 0;
    const score = icc + hta + agePts + diabetes + strokePts + vascular + female;

    let interpretation: string;
    if (score === 0) {
      interpretation = `Score ${score}: Bajo riesgo. Anticoagulación generalmente no indicada.`;
    } else if (score === 1) {
      interpretation = `Score ${score}: Riesgo intermedio. Considerar anticoagulación según contexto clínico.`;
    } else {
      interpretation = `Score ${score}: Alto riesgo (≥ 2). Anticoagulación oral recomendada salvo contraindicación.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation,
      formula: `ICC(${icc}) + HTA(${hta}) + Edad(${agePts}) + DM(${diabetes}) + ACV(${strokePts}) + Vasc(${vascular}) + Fem(${female}) = ${score}`,
    };
  },
};

/**
 * Calculadora: HAS-BLED — riesgo de sangrado mayor en anticoagulación.
 *
 * Cada factor suma 1 punto (máximo 9):
 *   HTA, función renal anormal, función hepática anormal, ACV previo,
 *   sangrado previo/predisposición, INR lábil, edad > 65,
 *   fármacos antitrombóticos/AINE, consumo de alcohol.
 *
 * Fuente: Pisters R et al. Chest. 2010;138(5):1093-1100.
 */
const hasBled: Calculator = {
  id: "has-bled",
  name: "HAS-BLED",
  description: "Estima el riesgo de sangrado mayor en pacientes con FA anticoagulados.",
  category: "Scores clínicos",
  source: "Pisters R et al. Chest. 2010;138(5):1093-1100.",
  fields: [
    {
      key: "hta",
      label: "H — HTA no controlada (PAS > 160 mmHg)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "renal",
      label: "A — Función renal anormal (diálisis, trasplante, Cr > 2.26 mg/dL)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "hepatic",
      label: "A — Función hepática anormal (cirrosis o bili > 2× + transaminasas > 3×)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "stroke",
      label: "S — ACV previo",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "bleeding",
      label: "B — Sangrado previo o predisposición",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "inr",
      label: "L — INR lábil (TTR < 60%)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "elderly",
      label: "E — Edad > 65 años",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "drugs",
      label: "D — Fármacos antiplaquetarios / AINE",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "alcohol",
      label: "D — Consumo excesivo de alcohol (≥ 8 unidades/semana)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
  ],
  compute(inputs) {
    const keys = ["hta", "renal", "hepatic", "stroke", "bleeding", "inr", "elderly", "drugs", "alcohol"];
    let score = 0;
    for (const k of keys) {
      const v = readSiNo(inputs, k);
      if (v === null) return null;
      score += v;
    }

    let interpretation: string;
    if (score < 3) {
      interpretation = `Score ${score}: Riesgo bajo-moderado de sangrado. Monitoreo habitual.`;
    } else {
      interpretation = `Score ${score}: Alto riesgo de sangrado (≥ 3). Valorar modificar factores corregibles antes de anticoagular.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation,
      formula: `Suma de 9 factores HAS-BLED = ${score} puntos`,
    };
  },
};

/**
 * Calculadora: Wells TVP — probabilidad clínica de trombosis venosa profunda.
 *
 * Factores (1 punto c/u): cáncer activo, parálisis/inmovilización MMII,
 * encamado > 3 días o cirugía mayor < 12 sem, dolor localizado en trayecto venoso,
 * edema de toda la pierna, edema de pantorrilla > 3 cm vs contralateral,
 * edema con fóvea unilateral, venas colaterales superficiales no varicosas,
 * TVP previa documentada.
 * Diagnóstico alternativo igual o más probable: −2 puntos.
 *
 * Fuente: Wells PS et al. Lancet. 1997;350(9094):1795-1798; J Thromb Haemost. 2003.
 */
const wellsTvp: Calculator = {
  id: "wells-tvp",
  name: "Wells TVP",
  description:
    "Estima la probabilidad clínica pretest de trombosis venosa profunda (Wells 1997/2003).",
  category: "Scores clínicos",
  source:
    "Wells PS et al. Lancet. 1997;350(9094):1795-1798. Validado en J Thromb Haemost 2003.",
  fields: [
    {
      key: "cancer",
      label: "Cáncer activo (tratamiento activo o paliativo en últimos 6 meses)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "paralysis",
      label: "Parálisis, paresia o yeso reciente en extremidad inferior",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "bedridden",
      label: "Encamado > 3 días o cirugía mayor < 12 semanas",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "tenderness",
      label: "Dolor localizado en trayecto del sistema venoso profundo",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "entireLeg",
      label: "Edema de toda la pierna",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "calfSwelling",
      label: "Edema de pantorrilla > 3 cm vs pierna contralateral",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "pittingEdema",
      label: "Edema con fóvea unilateral (más marcado en la pierna sintomática)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "collateralVeins",
      label: "Venas colaterales superficiales no varicosas",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "previousDvt",
      label: "TVP previa documentada",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "altDiagnosis",
      label: "Diagnóstico alternativo igual o más probable que TVP",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "−2 puntos si Sí",
    },
  ],
  compute(inputs) {
    const positiveKeys = [
      "cancer", "paralysis", "bedridden", "tenderness", "entireLeg",
      "calfSwelling", "pittingEdema", "collateralVeins", "previousDvt",
    ];
    let score = 0;
    for (const k of positiveKeys) {
      const v = readSiNo(inputs, k);
      if (v === null) return null;
      score += v;
    }
    const altDiag = readSiNo(inputs, "altDiagnosis");
    if (altDiag === null) return null;
    if (altDiag === 1) score -= 2;

    let interpretation: string;
    if (score >= 2) {
      interpretation = `Score ${score}: TVP probable (≥ 2). Realizar ecografía venosa proximal.`;
    } else {
      interpretation = `Score ${score}: TVP improbable (< 2). Considerar dímero-D; si elevado, ecografía.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation,
      formula: `Suma criterios Wells TVP = ${score} puntos`,
    };
  },
};

/**
 * Calculadora: Wells TEP — probabilidad clínica de tromboembolia pulmonar.
 *
 * Factores: signos de TVP (3), TEP diagnóstico más probable (3), FC > 100 (1.5),
 * inmovilización o cirugía < 4 sem (1.5), TVP/TEP previo (1.5), hemoptisis (1),
 * cáncer activo (1).
 *
 * Dos niveles: ≤ 4 improbable, > 4 probable.
 * Tres niveles: < 2 bajo, 2–6 moderado, > 6 alto.
 *
 * Fuente: Wells PS et al. Ann Intern Med. 2001;135(2):98-107.
 */
const wellsTep: Calculator = {
  id: "wells-tep",
  name: "Wells TEP",
  description: "Estima la probabilidad clínica pretest de tromboembolia pulmonar (Wells 2000).",
  category: "Scores clínicos",
  source: "Wells PS et al. Ann Intern Med. 2001;135(2):98-107.",
  fields: [
    {
      key: "dvtSigns",
      label: "Signos clínicos de TVP (edema, dolor a la palpación en MMII)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "3 puntos",
    },
    {
      key: "tepLikely",
      label: "TEP es el diagnóstico más probable o tan probable como otro",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "3 puntos",
    },
    {
      key: "tachycardia",
      label: "Frecuencia cardíaca > 100 lpm",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1.5 puntos",
    },
    {
      key: "immobilization",
      label: "Inmovilización ≥ 3 días o cirugía < 4 semanas",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1.5 puntos",
    },
    {
      key: "previousVte",
      label: "TVP o TEP previo documentado",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1.5 puntos",
    },
    {
      key: "hemoptysis",
      label: "Hemoptisis",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "cancer",
      label: "Cáncer activo (tratamiento activo o paliativo en últimos 6 meses)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
  ],
  compute(inputs) {
    const dvtSigns = readSiNo(inputs, "dvtSigns");
    const tepLikely = readSiNo(inputs, "tepLikely");
    const tachycardia = readSiNo(inputs, "tachycardia");
    const immobilization = readSiNo(inputs, "immobilization");
    const previousVte = readSiNo(inputs, "previousVte");
    const hemoptysis = readSiNo(inputs, "hemoptysis");
    const cancer = readSiNo(inputs, "cancer");

    if (
      dvtSigns === null || tepLikely === null || tachycardia === null ||
      immobilization === null || previousVte === null ||
      hemoptysis === null || cancer === null
    ) {
      return null;
    }

    const score =
      dvtSigns * 3 +
      tepLikely * 3 +
      tachycardia * 1.5 +
      immobilization * 1.5 +
      previousVte * 1.5 +
      hemoptysis * 1 +
      cancer * 1;

    const value = round(score, 1);

    // Dos niveles (uso clínico habitual)
    let biLevel: string;
    if (value <= 4) {
      biLevel = "2 niveles: improbable (≤ 4)";
    } else {
      biLevel = "2 niveles: probable (> 4)";
    }
    // Tres niveles
    let triLevel: string;
    if (value < 2) {
      triLevel = "3 niveles: bajo riesgo (< 2)";
    } else if (value <= 6) {
      triLevel = "3 niveles: riesgo moderado (2–6)";
    } else {
      triLevel = "3 niveles: alto riesgo (> 6)";
    }

    return {
      value,
      unit: "puntos",
      interpretation: `Score ${value}: ${biLevel}. ${triLevel}. Complementar con dímero-D y/o angioTC según protocolo.`,
      formula: `DVT(${dvtSigns * 3}) + TEP(${tepLikely * 3}) + FC(${tachycardia * 1.5}) + Inmov(${immobilization * 1.5}) + VTE(${previousVte * 1.5}) + Hemopt(${hemoptysis}) + Ca(${cancer}) = ${value}`,
    };
  },
};

/**
 * Calculadora: Escala de Coma de Glasgow (GCS).
 *
 * Tres componentes:
 *   Apertura ocular (E): Espontánea 4 / Voz 3 / Dolor 2 / Ninguna 1.
 *   Respuesta verbal (V): Orientada 5 / Confusa 4 / Palabras 3 / Sonidos 2 / Ninguna 1.
 *   Respuesta motora (M): Obedece 6 / Localiza 5 / Retira 4 / Flexión 3 / Extensión 2 / Ninguna 1.
 * Rango: 3–15.
 *
 * Fuente: Teasdale G, Jennett B. Lancet. 1974;304(7872):81-84.
 */
const glasgow: Calculator = {
  id: "glasgow",
  name: "Glasgow (GCS)",
  description: "Cuantifica el nivel de consciencia mediante apertura ocular, respuesta verbal y motora.",
  category: "Scores clínicos",
  source: "Teasdale G, Jennett B. Lancet. 1974;304(7872):81-84.",
  fields: [
    {
      key: "eye",
      label: "E — Apertura ocular",
      unit: "",
      type: "select",
      options: [
        { value: "4", label: "4 — Espontánea" },
        { value: "3", label: "3 — A la voz" },
        { value: "2", label: "2 — Al dolor" },
        { value: "1", label: "1 — Ninguna" },
      ],
    },
    {
      key: "verbal",
      label: "V — Respuesta verbal",
      unit: "",
      type: "select",
      options: [
        { value: "5", label: "5 — Orientada" },
        { value: "4", label: "4 — Confusa" },
        { value: "3", label: "3 — Palabras inapropiadas" },
        { value: "2", label: "2 — Sonidos incomprensibles" },
        { value: "1", label: "1 — Ninguna" },
      ],
    },
    {
      key: "motor",
      label: "M — Respuesta motora",
      unit: "",
      type: "select",
      options: [
        { value: "6", label: "6 — Obedece órdenes" },
        { value: "5", label: "5 — Localiza el dolor" },
        { value: "4", label: "4 — Retira al dolor" },
        { value: "3", label: "3 — Flexión anormal (decorticación)" },
        { value: "2", label: "2 — Extensión anormal (descerebración)" },
        { value: "1", label: "1 — Ninguna" },
      ],
    },
  ],
  compute(inputs) {
    const eyeStr = readSelect(inputs, "eye");
    const verbalStr = readSelect(inputs, "verbal");
    const motorStr = readSelect(inputs, "motor");
    if (eyeStr === null || verbalStr === null || motorStr === null) return null;

    const eye = parseInt(eyeStr, 10);
    const verbal = parseInt(verbalStr, 10);
    const motor = parseInt(motorStr, 10);
    if (!Number.isFinite(eye) || !Number.isFinite(verbal) || !Number.isFinite(motor)) return null;

    const score = eye + verbal + motor;
    if (score < 3 || score > 15) return null;

    let severity: string;
    if (score >= 13) {
      severity = "TCE leve (13–15). Observación clínica.";
    } else if (score >= 9) {
      severity = "TCE moderado (9–12). Ingreso hospitalario y monitoreo neurológico.";
    } else {
      severity = `TCE grave (≤ 8). Considerar asegurar vía aérea e ingreso a UCI.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation: `GCS ${score} (E${eye}+V${verbal}+M${motor}): ${severity}`,
      formula: `E(${eye}) + V(${verbal}) + M(${motor}) = ${score}`,
    };
  },
};

/**
 * Calculadora: CURB-65 — gravedad de neumonía adquirida en la comunidad.
 *
 * Cada criterio suma 1 punto:
 *   C — Confusión (nueva), U — Urea > 7 mmol/L (BUN > 19 mg/dL),
 *   R — Frecuencia respiratoria ≥ 30, B — PAS < 90 o PAD ≤ 60,
 *   65 — Edad ≥ 65 años.
 *
 * Fuente: Lim WS et al. Thorax. 2003;58(5):377-382.
 */
const curb65: Calculator = {
  id: "curb-65",
  name: "CURB-65",
  description: "Evalúa la gravedad de la neumonía adquirida en la comunidad y guía el lugar de atención.",
  category: "Scores clínicos",
  source: "Lim WS et al. Thorax. 2003;58(5):377-382.",
  fields: [
    {
      key: "confusion",
      label: "C — Confusión (nueva desorientación en persona, lugar o tiempo)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "urea",
      label: "U — Urea > 7 mmol/L o BUN > 19 mg/dL",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "rr",
      label: "R — Frecuencia respiratoria ≥ 30 rpm",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "bp",
      label: "B — PAS < 90 mmHg o PAD ≤ 60 mmHg",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "age65",
      label: "65 — Edad ≥ 65 años",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
  ],
  compute(inputs) {
    const keys = ["confusion", "urea", "rr", "bp", "age65"];
    let score = 0;
    for (const k of keys) {
      const v = readSiNo(inputs, k);
      if (v === null) return null;
      score += v;
    }

    let interpretation: string;
    if (score <= 1) {
      interpretation = `Score ${score}: Riesgo bajo. Tratamiento ambulatorio con seguimiento.`;
    } else if (score === 2) {
      interpretation = `Score ${score}: Riesgo moderado. Considerar hospitalización corta u observación.`;
    } else {
      interpretation = `Score ${score}: Riesgo alto (≥ 3). Ingreso hospitalario; puntaje ≥ 4 valorar UCI.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation,
      formula: `C(${readSiNo(inputs, "confusion")}) + U(${readSiNo(inputs, "urea")}) + R(${readSiNo(inputs, "rr")}) + B(${readSiNo(inputs, "bp")}) + 65(${readSiNo(inputs, "age65")}) = ${score}`,
    };
  },
};

/**
 * Calculadora: qSOFA — detección rápida de riesgo de sepsis.
 *
 * Tres criterios binarios (1 punto c/u):
 *   FR ≥ 22 rpm, alteración del estado mental (GCS < 15), PAS ≤ 100 mmHg.
 * Rango: 0–3. Puntaje ≥ 2 indica mayor riesgo de mortalidad/sepsis.
 *
 * Fuente: Singer M et al. (Sepsis-3). JAMA. 2016;315(8):801-810.
 */
const qsofa: Calculator = {
  id: "qsofa",
  name: "qSOFA",
  description: "Detección rápida de riesgo de sepsis y mortalidad en pacientes no-UCI (Sepsis-3).",
  category: "Scores clínicos",
  source: "Singer M et al. (Sepsis-3). JAMA. 2016;315(8):801-810.",
  fields: [
    {
      key: "rr",
      label: "Frecuencia respiratoria ≥ 22 rpm",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "mentalStatus",
      label: "Alteración del estado mental (Glasgow < 15)",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
    {
      key: "sbp",
      label: "PAS ≤ 100 mmHg",
      unit: "",
      type: "select",
      options: siNoOptions,
      help: "1 punto",
    },
  ],
  compute(inputs) {
    const rr = readSiNo(inputs, "rr");
    const mentalStatus = readSiNo(inputs, "mentalStatus");
    const sbp = readSiNo(inputs, "sbp");
    if (rr === null || mentalStatus === null || sbp === null) return null;

    const score = rr + mentalStatus + sbp;

    let interpretation: string;
    if (score < 2) {
      interpretation = `Score ${score}: Riesgo bajo. Monitoreo habitual y reevaluación.`;
    } else {
      interpretation = `Score ${score}: Mayor riesgo de mortalidad/sepsis (≥ 2). Evaluar disfunción orgánica (SOFA completo), cultivos e inicio precoz de tratamiento.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation,
      formula: `FR(${rr}) + Mental(${mentalStatus}) + PAS(${sbp}) = ${score}`,
    };
  },
};

/**
 * Calculadora: Test de Apgar — valoración del recién nacido.
 *
 * Cinco parámetros puntuados 0–2 (máximo 10):
 *   A — Apariencia/Color, P — Pulso/FC, G — Gesto/Irritabilidad refleja,
 *   A — Actividad/Tono muscular, R — Respiración/Esfuerzo respiratorio.
 *
 * Fuente: Apgar V. Curr Res Anesth Analg. 1953;32(4):260-267.
 */
const apgar: Calculator = {
  id: "apgar",
  name: "APGAR",
  description: "Valora el estado del recién nacido al minuto y a los 5 minutos de vida.",
  category: "Scores clínicos",
  source: "Apgar V. Curr Res Anesth Analg. 1953;32(4):260-267.",
  fields: [
    {
      key: "heartRate",
      label: "A — Frecuencia cardíaca",
      unit: "",
      type: "select",
      options: [
        { value: "0", label: "0 — Ausente" },
        { value: "1", label: "1 — < 100 lpm" },
        { value: "2", label: "2 — ≥ 100 lpm" },
      ],
    },
    {
      key: "respiration",
      label: "P — Esfuerzo respiratorio",
      unit: "",
      type: "select",
      options: [
        { value: "0", label: "0 — Ausente" },
        { value: "1", label: "1 — Débil / irregular" },
        { value: "2", label: "2 — Llanto vigoroso" },
      ],
    },
    {
      key: "muscleTone",
      label: "G — Tono muscular",
      unit: "",
      type: "select",
      options: [
        { value: "0", label: "0 — Flácido" },
        { value: "1", label: "1 — Cierta flexión de extremidades" },
        { value: "2", label: "2 — Movimiento activo" },
      ],
    },
    {
      key: "reflex",
      label: "A — Irritabilidad refleja (respuesta a estímulo nasal)",
      unit: "",
      type: "select",
      options: [
        { value: "0", label: "0 — Sin respuesta" },
        { value: "1", label: "1 — Mueca" },
        { value: "2", label: "2 — Tos / estornudo / llanto" },
      ],
    },
    {
      key: "color",
      label: "R — Color / Apariencia",
      unit: "",
      type: "select",
      options: [
        { value: "0", label: "0 — Azul/pálido en todo el cuerpo" },
        { value: "1", label: "1 — Cuerpo rosado, extremidades azules (acrocianosis)" },
        { value: "2", label: "2 — Completamente rosado" },
      ],
    },
  ],
  compute(inputs) {
    const keys = ["heartRate", "respiration", "muscleTone", "reflex", "color"];
    let score = 0;
    for (const k of keys) {
      const str = readSelect(inputs, k);
      if (str === null) return null;
      const pts = parseInt(str, 10);
      if (!Number.isFinite(pts)) return null;
      score += pts;
    }

    if (score < 0 || score > 10) return null;

    let interpretation: string;
    if (score >= 7) {
      interpretation = `APGAR ${score}: Normal (7–10). Cuidados de rutina del recién nacido.`;
    } else if (score >= 4) {
      interpretation = `APGAR ${score}: Moderadamente deprimido (4–6). Estimulación y oxigenoterapia; preparar reanimación.`;
    } else {
      interpretation = `APGAR ${score}: Gravemente deprimido (0–3). Reanimación neonatal inmediata.`;
    }

    return {
      value: score,
      unit: "puntos",
      interpretation,
      formula: `FC(${readSelect(inputs, "heartRate")}) + Resp(${readSelect(inputs, "respiration")}) + Tono(${readSelect(inputs, "muscleTone")}) + Reflejo(${readSelect(inputs, "reflex")}) + Color(${readSelect(inputs, "color")}) = ${score}`,
    };
  },
};

/** Registro de todas las calculadoras disponibles, en orden de presentación. */
export const CALCULATORS: readonly Calculator[] = [
  weightDose,
  cockcroftGault,
  bmi,
  pediatricDose,
  // Antropometría
  bsaMosteller,
  pesoIdealDevine,
  pesoAjustado,
  // Función renal
  tfgCkdEpi,
  // Laboratorio
  anionGap,
  sodioCorregido,
  calcioCorregido,
  // Infusión
  goteoIV,
  solucionesHipertonicas,
  // Cuidados respiratorios
  rox,
  // Pediatría
  hollidaySegar,
  // Scores clínicos
  cha2ds2vasc,
  hasBled,
  wellsTvp,
  wellsTep,
  glasgow,
  curb65,
  qsofa,
  apgar,
];

/**
 * Busca una calculadora por su id.
 *
 * @param id identificador de la calculadora
 * @returns la calculadora, o `undefined` si no existe
 */
export function getCalculator(id: string): Calculator | undefined {
  return CALCULATORS.find((calc) => calc.id === id);
}

/**
 * Determina si un campo debe mostrarse según el estado actual del formulario.
 *
 * Un campo sin `showWhen` siempre es visible. Si tiene `showWhen`, sólo es
 * visible cuando el campo controlador tiene uno de los valores indicados.
 *
 * @param field campo a evaluar
 * @param values estado del formulario (valores como strings por clave)
 * @returns `true` si el campo debe renderizarse
 */
export function isFieldVisible(
  field: CalculatorField,
  values: Readonly<Record<string, string>>,
): boolean {
  if (!field.showWhen) {
    return true;
  }
  return field.showWhen.in.includes(values[field.showWhen.field] ?? "");
}

/**
 * Filtra calculadoras por término libre sobre nombre, descripción y categoría.
 *
 * @param query término de búsqueda (case-insensitive); vacío devuelve todas
 * @returns las calculadoras que coinciden
 */
export function searchCalculators(query: string): readonly Calculator[] {
  const term = query.trim().toLowerCase();
  if (term.length === 0) {
    return CALCULATORS;
  }
  return CALCULATORS.filter((calc) =>
    `${calc.name} ${calc.description} ${calc.category}`.toLowerCase().includes(term),
  );
}
