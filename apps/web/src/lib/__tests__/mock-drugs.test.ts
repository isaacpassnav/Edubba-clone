/**
 * Tests unitarios del dataset mock de búsqueda.
 *
 * Cubre `searchMockDrugs` (async): query vacío → [], coincidencia por prefijo,
 * robustez ante caracteres especiales, y orden por relevancia. Determinista:
 * el dataset es estático; la latencia simulada (~120ms) se resuelve dentro del
 * timeout por defecto de Vitest.
 */

import { describe, expect, it } from "vitest";
import { searchMockDrugs, MOCK_DRUGS } from "@/lib/mock-drugs";

describe("searchMockDrugs", () => {
  it("query vacío → array vacío", async () => {
    await expect(searchMockDrugs("")).resolves.toEqual([]);
  });

  it("query sólo de espacios → array vacío", async () => {
    await expect(searchMockDrugs("   ")).resolves.toEqual([]);
  });

  it("'metf' incluye Metformina", async () => {
    const results = await searchMockDrugs("metf");
    expect(results.some((r) => r.drug.generic_name === "Metformina")).toBe(true);
  });

  it("es insensible a acentos: 'losartan' encuentra Losartán", async () => {
    const results = await searchMockDrugs("losartan");
    expect(results.some((r) => r.drug.generic_name === "Losartán")).toBe(true);
  });

  it("caracteres especiales no rompen la búsqueda (devuelve [])", async () => {
    const results = await searchMockDrugs("%_*]({");
    expect(Array.isArray(results)).toBe(true);
    expect(results).toEqual([]);
  });

  it("'diabetes' encuentra fármacos por indicación", async () => {
    const results = await searchMockDrugs("diabetes");
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.matchType === "indication")).toBe(true);
  });

  it("devuelve los resultados ordenados por prioridad de coincidencia", async () => {
    // 'dol' aparece en marcas (Doloral, Dolofen, Dolex) y en indicaciones (Dolor).
    const results = await searchMockDrugs("dol");
    const priorities = results.map((r) => r.matchType);
    // Ningún 'indication' debe aparecer antes que un 'brand'.
    const firstIndication = priorities.indexOf("indication");
    const lastBrand = priorities.lastIndexOf("brand");
    if (firstIndication !== -1 && lastBrand !== -1) {
      expect(firstIndication).toBeGreaterThan(lastBrand);
    }
    expect(results.length).toBeGreaterThan(0);
  });

  it("no devuelve más resultados que fármacos en el dataset", async () => {
    const results = await searchMockDrugs("a");
    expect(results.length).toBeLessThanOrEqual(MOCK_DRUGS.length);
  });
});
