import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  diagnosisCatalogSchema,
  medicationCatalogSchema,
} from "../src/validation/schemas.ts";

test("zod rejects incomplete medication records", () => {
  const result = medicationCatalogSchema.safeParse([
    {
      id: "missing-required-fields",
    },
  ]);

  assert.equal(result.success, false);
});

test("zod validates the recursive diagnosis catalog", async () => {
  const diagnoses = diagnosisCatalogSchema.parse(
    JSON.parse(
      await readFile(new URL("../../db/data/diagnoses.json", import.meta.url), "utf8"),
    ),
  );

  assert.equal(diagnoses[0]?.code, "01");
  assert.ok(diagnoses[0]?.children?.length);
});
