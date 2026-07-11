import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import {
  connect,
  countDemoRows,
  createTempDatabasePath,
  foreignKeyViolations,
  initializeDatabase,
  runCrudDemo,
  safetyJoin,
  searchDrugs,
  tableCounts,
} from "../src/edubba-sql-demo.mjs";

function createTestDatabase() {
  const database = connect(createTempDatabasePath());
  initializeDatabase(database);
  return database;
}

test("seed data creates the expected table counts", () => {
  const database = createTestDatabase();
  try {
    assert.deepEqual(tableCounts(database), {
      drugs: 8,
      dosage_guides: 2,
      drug_interactions: 6,
    });
  } finally {
    database.close();
  }
});

test("search finds ibuprofen as the best match", () => {
  const database = createTestDatabase();
  try {
    const rows = searchDrugs(database, "ibuprofeno", 5);
    assert.equal(rows[0].med_drug_id, "MED-IBUPROFEN");
  } finally {
    database.close();
  }
});

test("safety JOIN returns severe and moderate interactions", () => {
  const database = createTestDatabase();
  try {
    const [ibuprofen] = searchDrugs(database, "ibuprofeno", 1);
    const rows = safetyJoin(database, ibuprofen.id);
    const severities = new Set(rows.map((row) => row.severity));

    assert.equal(rows.length, 6);
    assert.equal(severities.has("severe"), true);
    assert.equal(severities.has("moderate"), true);
  } finally {
    database.close();
  }
});

test("foreign-key check returns no violations", () => {
  const database = createTestDatabase();
  try {
    assert.deepEqual(foreignKeyViolations(database), []);
  } finally {
    database.close();
  }
});

test("CRUD demo leaves no temporary demo row", () => {
  const database = createTestDatabase();
  try {
    const result = runCrudDemo(database, { log: () => {} });
    assert.equal(result.remaining, 0);
    assert.equal(countDemoRows(database, result.demoMedDrugId), 0);
  } finally {
    database.close();
  }
});

test("foreign keys reject a dosage guide for a missing drug", () => {
  const database = new DatabaseSync(":memory:");
  try {
    database.exec("PRAGMA foreign_keys = ON;");
    initializeDatabase(database);

    assert.throws(() => {
      database
        .prepare(`
          INSERT INTO dosage_guides (id, drug_id, population, unit)
          VALUES (?, ?, ?, ?)
        `)
        .run("bad-dose", "missing-drug", "adult", "mg");
    }, /constraint/i);
  } finally {
    database.close();
  }
});
