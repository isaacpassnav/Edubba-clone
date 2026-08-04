import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const medications = JSON.parse(
  await readFile(new URL("../../../packages/db/data/medications.json", import.meta.url), "utf8"),
);
const diagnoses = JSON.parse(
  await readFile(new URL("../../../packages/db/data/diagnoses.json", import.meta.url), "utf8"),
);

function countDiagnosisNodes(nodes) {
  return nodes.reduce(
    (total, node) => total + 1 + countDiagnosisNodes(node.children ?? []),
    0,
  );
}

test("module 2 medication file contains exactly five medications", () => {
  assert.equal(medications.length, 5);
});

test("medication data has searchable fields and interactions", () => {
  const ibuprofen = medications.find((medication) => medication.genericName === "Ibuprofeno");

  assert.ok(ibuprofen);
  assert.equal(ibuprofen.medDrugId, "MED-IBUPROFEN");
  assert.equal(ibuprofen.atcCode, "C01EB");
  assert.ok(ibuprofen.indications.some((item) => item.toLowerCase().includes("fiebre")));
  assert.ok(ibuprofen.relatedInteractions.includes("Warfarina"));
  assert.ok(ibuprofen.mechanism.length > 100);
});

test("diagnosis hierarchy supports recursive traversal", () => {
  assert.equal(countDiagnosisNodes(diagnoses), 14);
});
