/**
 * Tests unitarios de la lógica de coincidencia y ranking de fármacos.
 *
 * Cubre `normalize`, `matchDrug` y `rankResults` usando `MOCK_DRUGS` como
 * fixtures reales (metformina, ibuprofeno, warfarina, amoxicilina, losartán…).
 * Cada test es determinista: `matchDrug` es pura y no tiene latencia.
 */

import { describe, expect, it } from "vitest";
import {
  matchDrug,
  normalize,
  rankResults,
  type DrugSearchResult,
  type MockDrug,
} from "@/lib/drug-match";
import { MOCK_DRUGS } from "@/lib/mock-drugs";

/** Recupera un fármaco del fixture por su id (lanza si no existe). */
function getDrug(id: string): MockDrug {
  const drug = MOCK_DRUGS.find((d) => d.id === id);
  if (!drug) {
    throw new Error(`Fixture ausente: ${id}`);
  }
  return drug;
}

const metformina = getDrug("drg-metformina");
const ibuprofeno = getDrug("drg-ibuprofeno");
const losartan = getDrug("drg-losartan");

describe("normalize", () => {
  it("pasa a minúsculas", () => {
    expect(normalize("METFORMINA")).toBe("metformina");
  });

  it("elimina los signos diacríticos (tildes)", () => {
    expect(normalize("Losartán")).toBe("losartan");
  });

  it("normaliza varios acentos a la vez", () => {
    expect(normalize("ÁÉÍÓÚ")).toBe("aeiou");
  });

  it("deja intacto un texto ya normalizado", () => {
    expect(normalize("ibuprofeno")).toBe("ibuprofeno");
  });
});

describe("matchDrug — coincidencia por genérico", () => {
  it("coincide por nombre genérico exacto", () => {
    const result = matchDrug(metformina, normalize("metformina"));
    expect(result).not.toBeNull();
    expect(result?.matchType).toBe("generic");
    expect(result?.matchText).toBe("Metformina");
  });

  it("coincide por nombre genérico parcial (3 letras)", () => {
    const result = matchDrug(metformina, normalize("met"));
    expect(result?.matchType).toBe("generic");
  });

  it("es insensible a acentos: 'losartan' (sin tilde) coincide con 'Losartán'", () => {
    const result = matchDrug(losartan, normalize("losartan"));
    expect(result?.matchType).toBe("generic");
    expect(result?.matchText).toBe("Losartán");
  });

  it("es insensible a acentos: 'losartán' (con tilde) también coincide", () => {
    const result = matchDrug(losartan, normalize("losartán"));
    expect(result?.matchType).toBe("generic");
  });
});

describe("matchDrug — coincidencia por marca", () => {
  it("coincide por nombre comercial y devuelve matchType 'brand' con país", () => {
    // 'Advil' es la marca mexicana de ibuprofeno.
    const result = matchDrug(ibuprofeno, normalize("advil"));
    expect(result?.matchType).toBe("brand");
    expect(result?.matchText).toBe("Advil");
    expect(result?.matchCountry).toBe("MX");
  });

  it("coincide por marca de metformina (Glucophage, PE)", () => {
    const result = matchDrug(metformina, normalize("glucophage"));
    expect(result?.matchType).toBe("brand");
    expect(result?.matchCountry).toBe("PE");
  });
});

describe("matchDrug — coincidencia por indicación / enfermedad", () => {
  it("'diabetes' coincide con Metformina por indicación", () => {
    const result = matchDrug(metformina, normalize("diabetes"));
    expect(result?.matchType).toBe("indication");
    expect(result?.matchText).toBe("Diabetes tipo 2");
  });
});

describe("matchDrug — coincidencia por código y clase", () => {
  it("coincide por código ATC", () => {
    const result = matchDrug(metformina, normalize("A10BA02"));
    expect(result?.matchType).toBe("atc");
    expect(result?.matchText).toBe("A10BA02");
  });

  it("coincide por código DIGEMID", () => {
    const result = matchDrug(metformina, normalize("EG-04521"));
    expect(result?.matchType).toBe("digemid");
  });

  it("coincide por clase terapéutica", () => {
    const result = matchDrug(ibuprofeno, normalize("aine"));
    expect(result?.matchType).toBe("class");
  });
});

describe("matchDrug — prioridad de campos", () => {
  it("prefiere genérico sobre indicación cuando ambos podrían coincidir", () => {
    // 'metformina' está en el genérico; no debe degradar a otro campo.
    const result = matchDrug(metformina, normalize("metformina"));
    expect(result?.matchType).toBe("generic");
  });
});

describe("matchDrug — sin coincidencia", () => {
  it("devuelve null cuando el término no aparece en ningún campo", () => {
    const result = matchDrug(metformina, normalize("zzzzz"));
    expect(result).toBeNull();
  });

  it("un typo real ('metfomina') no coincide", () => {
    const result = matchDrug(metformina, normalize("metfomina"));
    expect(result).toBeNull();
  });
});

describe("rankResults", () => {
  it("ordena genérico antes que marca antes que indicación", () => {
    const generic: DrugSearchResult = {
      drug: metformina,
      matchType: "generic",
      matchText: "Metformina",
    };
    const brand: DrugSearchResult = {
      drug: ibuprofeno,
      matchType: "brand",
      matchText: "Advil",
      matchCountry: "MX",
    };
    const indication: DrugSearchResult = {
      drug: losartan,
      matchType: "indication",
      matchText: "Hipertensión arterial",
    };

    const ranked = rankResults([indication, brand, generic]);
    expect(ranked.map((r) => r.matchType)).toEqual([
      "generic",
      "brand",
      "indication",
    ]);
  });

  it("a igualdad de tipo, ordena alfabéticamente por genérico", () => {
    const a: DrugSearchResult = {
      drug: ibuprofeno, // Ibuprofeno
      matchType: "generic",
      matchText: "Ibuprofeno",
    };
    const b: DrugSearchResult = {
      drug: metformina, // Metformina
      matchType: "generic",
      matchText: "Metformina",
    };
    const ranked = rankResults([b, a]);
    expect(ranked[0]?.drug.generic_name).toBe("Ibuprofeno");
    expect(ranked[1]?.drug.generic_name).toBe("Metformina");
  });

  it("no muta la lista de entrada", () => {
    const input: DrugSearchResult[] = [
      { drug: losartan, matchType: "indication", matchText: "Hipertensión arterial" },
      { drug: metformina, matchType: "generic", matchText: "Metformina" },
    ];
    const snapshot = [...input];
    rankResults(input);
    expect(input).toEqual(snapshot);
  });
});
