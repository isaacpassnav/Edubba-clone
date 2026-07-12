import {
  dosageGuidesForDrug,
  foreignKeyViolations,
  listPublishedDrugs,
  safetyJoin,
  searchDrugs,
  tableCounts,
} from "../db/queries.mjs";
import { summarizeSeverity } from "../domain/severity.mjs";

export function printDatabaseSummary(database) {
  console.log("\nDatabase summary");
  for (const [table, total] of Object.entries(tableCounts(database))) {
    console.log(`   - ${table}: ${total} row(s)`);
  }
}

export function printIntegrityReport(database) {
  const violations = foreignKeyViolations(database);
  console.log("\nIntegrity report");
  if (violations.length === 0) {
    console.log("   - foreign-key check: OK");
    return;
  }

  console.log(`   - foreign-key violations: ${violations.length}`);
  for (const violation of violations) {
    console.log(`     ${JSON.stringify(violation)}`);
  }
}

export function printDrugList(database) {
  console.log("\nPublished medication catalog");
  for (const row of listPublishedDrugs(database)) {
    console.log(`   - ${row.generic_name} (${row.med_drug_id}) class=${row.drug_class}`);
  }
}

export function printSearchReport(database, term, limit) {
  console.log(`\n1) RETRIEVE: medication search for "${term}"`);
  const rows = searchDrugs(database, term, limit);

  if (rows.length === 0) {
    console.log("   No published medications matched the search term.");
    return;
  }

  for (const row of rows) {
    console.log(
      `   - ${row.generic_name} (${row.med_drug_id}) class=${row.drug_class} score=${row.match_score}`,
    );
  }

  const selected = rows[0];
  console.log(`\n2) RELATED TABLE READ: dosage guide for ${selected.generic_name}`);
  const dosageRows = dosageGuidesForDrug(database, selected.id);

  if (dosageRows.length === 0) {
    console.log("   No dosage guide found for this medication.");
  }

  for (const row of dosageRows) {
    console.log(
      `   - ${row.population}: ${row.dose_min}-${row.dose_max} ${row.unit} ${row.frequency} via ${row.route}`,
    );
    if (row.special_notes) {
      console.log(`     note: ${row.special_notes}`);
    }
  }

  console.log(
    `\n3) JOIN: safety report from drugs + drug_interactions for ${selected.generic_name}`,
  );
  const interactions = safetyJoin(database, selected.id);

  if (interactions.length === 0) {
    console.log("   No curated interactions found for this medication.");
    return;
  }

  const summary = summarizeSeverity(interactions);
  const summaryText = Object.entries(summary)
    .map(([severity, count]) => `${severity}=${count}`)
    .join(", ");
  console.log(`   Summary: ${interactions.length} interaction(s); ${summaryText}`);

  for (const row of interactions) {
    console.log(
      `   - ${row.severity.toUpperCase()}: ${row.source_generic_name} + ${row.interacting_generic_name}`,
    );
    console.log(`     effect: ${row.clinical_effect}`);
    console.log(`     management: ${row.management}`);
  }
}
