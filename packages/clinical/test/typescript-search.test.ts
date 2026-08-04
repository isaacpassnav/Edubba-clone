import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { searchMedicationCatalog } from "../src/search/medication-search.ts";
import { medicationCatalogSchema } from "../src/validation/schemas.ts";

const medications = medicationCatalogSchema.parse(
  JSON.parse(
    await readFile(new URL("../../db/data/medications.json", import.meta.url), "utf8"),
  ),
);

test("zod validates the medication catalog shape", () => {
  assert.equal(medications.length, 5);
  assert.ok(medications.every((medication) => medication.id && medication.medDrugId));
});

test("typescript search resolves a realistic typo to Paracetamol", () => {
  const [result] = searchMedicationCatalog(medications, "paracetal");

  assert.ok(result);
  assert.equal(result.medication.genericName, "Paracetamol");
  assert.equal(result.matchType, "generic");
});

test("typescript search can filter by drug class", () => {
  const [result] = searchMedicationCatalog(medications, "dolor", {
    selectedClass: "Anilides",
  });

  assert.ok(result);
  assert.equal(result.medication.genericName, "Paracetamol");
});
