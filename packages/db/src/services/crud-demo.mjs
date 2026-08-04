import { randomUUID } from "node:crypto";
import { countDemoRows } from "../db/queries.mjs";

export function runCrudDemo(database, { commit = false, log = console.log } = {}) {
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  const demoDrugId = `drug-demo-${suffix}`;
  const demoDoseId = `dose-demo-${suffix}`;
  const demoMedDrugId = `MED-SPRINT-SQL-DEMO-${suffix}`;

  log("\n4) CRUD: transaction demo");
  log(`   demo med_drug_id: ${demoMedDrugId}`);

  database.exec("BEGIN");
  try {
    database
      .prepare(`
        INSERT INTO drugs (
          id, med_drug_id, generic_name, drug_class, indications
        )
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(
        demoDrugId,
        demoMedDrugId,
        "Sprint SQL demo medication",
        "Demo class",
        "CSE 310 CRUD demonstration",
      );
    log("   CREATE: inserted one medication.");

    database
      .prepare(`
        INSERT INTO dosage_guides (id, drug_id, population, unit)
        VALUES (?, ?, ?, ?)
      `)
      .run(demoDoseId, demoDrugId, "adult", "mg");
    log("   CREATE: inserted one dosage guide.");

    const updateResult = database
      .prepare(`
        UPDATE dosage_guides
        SET
          dose_min = ?,
          dose_max = ?,
          frequency = ?,
          route = ?,
          special_notes = ?
        WHERE id = ?
      `)
      .run(
        500,
        1000,
        "cada 8 horas",
        "VO",
        "Updated during the CSE 310 SQL sprint demo.",
        demoDoseId,
      );
    log(`   UPDATE: updated dosage guide rows=${updateResult.changes}.`);

    const readRows = database
      .prepare(`
        SELECT
          d.med_drug_id,
          d.generic_name,
          dg.population,
          dg.dose_min,
          dg.dose_max,
          dg.unit,
          dg.frequency,
          dg.route
        FROM drugs AS d
        JOIN dosage_guides AS dg ON dg.drug_id = d.id
        WHERE d.med_drug_id = ?
      `)
      .all(demoMedDrugId);

    for (const row of readRows) {
      log(
        `   READ: ${row.generic_name} ${row.dose_min}-${row.dose_max} ${row.unit} ${row.frequency} (${row.population})`,
      );
    }

    const deletedDoses = database
      .prepare("DELETE FROM dosage_guides WHERE id = ?")
      .run(demoDoseId).changes;
    log(`   DELETE: dosage guide rows=${deletedDoses}.`);

    const deletedDrugs = database
      .prepare("DELETE FROM drugs WHERE id = ?")
      .run(demoDrugId).changes;
    log(`   DELETE: medication rows=${deletedDrugs}.`);

    if (commit) {
      database.exec("COMMIT");
      log("   COMMIT: transaction completed after cleanup.");
    } else {
      database.exec("ROLLBACK");
      log("   ROLLBACK: transaction intentionally rolled back.");
    }
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }

  const remaining = countDemoRows(database, demoMedDrugId);
  log(`   VERIFY: demo medication rows remaining=${remaining}.`);
  return { demoMedDrugId, remaining };
}
