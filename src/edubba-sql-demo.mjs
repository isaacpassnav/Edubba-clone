import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, "..");
const SCHEMA_FILE = join(ROOT_DIR, "sql", "schema.sql");
const SEED_FILE = join(ROOT_DIR, "sql", "seed.sql");
const DEFAULT_DB = join(ROOT_DIR, "data", "edubba_demo.sqlite");

const SEVERITY_ORDER = {
  contraindicated: 1,
  severe: 2,
  moderate: 3,
  mild: 4,
};

export function parseArgs(argv = process.argv.slice(2)) {
  const options = {
    db: DEFAULT_DB,
    search: "ibuprofeno",
    limit: 5,
    list: false,
    integrity: false,
    reset: false,
    write: false,
    commit: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--list") {
      options.list = true;
    } else if (arg === "--integrity") {
      options.integrity = true;
    } else if (arg === "--reset") {
      options.reset = true;
    } else if (arg === "--write") {
      options.write = true;
    } else if (arg === "--commit") {
      options.commit = true;
    } else if (arg === "--db") {
      options.db = argv[index + 1] ?? options.db;
      index += 1;
    } else if (arg.startsWith("--db=")) {
      options.db = arg.slice("--db=".length);
    } else if (arg === "--search") {
      options.search = argv[index + 1] ?? options.search;
      index += 1;
    } else if (arg.startsWith("--search=")) {
      options.search = arg.slice("--search=".length);
    } else if (arg === "--limit") {
      options.limit = Number.parseInt(argv[index + 1] ?? `${options.limit}`, 10);
      index += 1;
    } else if (arg.startsWith("--limit=")) {
      options.limit = Number.parseInt(arg.slice("--limit=".length), 10);
    }
  }

  if (!Number.isFinite(options.limit) || options.limit < 1) {
    options.limit = 5;
  }

  options.limit = Math.min(options.limit, 25);
  options.search = options.search.trim() || "ibuprofeno";
  return options;
}

export function printHelp() {
  console.log(`Edubba Clone SQL demo

Commands:
  npm run demo
  npm run demo -- --search warfarina
  npm run demo -- --list
  npm run demo -- --integrity
  npm run demo -- --write
  npm test

Options:
  --search <term>   Medication search term
  --limit <number>  Max search results, 1-25
  --list            List published medications
  --integrity       Run SQLite foreign-key integrity check
  --reset           Delete and recreate the local database
  --write           Run CRUD transaction demo
  --commit          Commit after deleting temporary CRUD rows`);
}

export function validateProjectFiles() {
  const missing = [SCHEMA_FILE, SEED_FILE].filter((path) => !existsSync(path));
  if (missing.length > 0) {
    throw new Error(`Missing required SQL file(s): ${missing.join(", ")}`);
  }
}

export function createTempDatabasePath() {
  return join(mkdtempSync(join(tmpdir(), "edubba-clone-")), "demo.sqlite");
}

export function resetDatabase(dbPath) {
  if (existsSync(dbPath)) {
    rmSync(dbPath);
  }
}

export function connect(dbPath = DEFAULT_DB) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const database = new DatabaseSync(dbPath);
  database.exec("PRAGMA foreign_keys = ON;");
  return database;
}

export function initializeDatabase(database) {
  database.exec(readFileSync(SCHEMA_FILE, "utf8"));
  database.exec(readFileSync(SEED_FILE, "utf8"));
}

export function tableCounts(database) {
  const counts = {};
  for (const table of ["drugs", "dosage_guides", "drug_interactions"]) {
    counts[table] = database.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total;
  }
  return counts;
}

export function foreignKeyViolations(database) {
  return database.prepare("PRAGMA foreign_key_check").all();
}

export function listPublishedDrugs(database) {
  return database
    .prepare(`
      SELECT med_drug_id, generic_name, drug_class
      FROM drugs
      WHERE review_status = 'published'
      ORDER BY generic_name ASC
    `)
    .all();
}

export function searchDrugs(database, term, limit = 5) {
  const normalized = term.trim().toLowerCase();
  if (normalized.length === 0) {
    return [];
  }

  const safeLimit = Math.max(1, Math.min(limit, 25));
  const pattern = `%${normalized}%`;

  return database
    .prepare(`
      SELECT
        id,
        med_drug_id,
        generic_name,
        drug_class,
        indications,
        (
          CASE WHEN lower(generic_name) = ? THEN 100 ELSE 0 END +
          CASE WHEN lower(generic_name) LIKE ? THEN 40 ELSE 0 END +
          CASE WHEN lower(drug_class) LIKE ? THEN 20 ELSE 0 END +
          CASE WHEN lower(indications) LIKE ? THEN 10 ELSE 0 END
        ) AS match_score
      FROM drugs
      WHERE review_status = 'published'
        AND (
             lower(generic_name) LIKE ?
          OR lower(drug_class) LIKE ?
          OR lower(indications) LIKE ?
        )
      ORDER BY match_score DESC, generic_name ASC
      LIMIT ?
    `)
    .all(normalized, pattern, pattern, pattern, pattern, pattern, pattern, safeLimit);
}

export function dosageGuidesForDrug(database, drugId) {
  return database
    .prepare(`
      SELECT population, dose_min, dose_max, unit, frequency, route, special_notes
      FROM dosage_guides
      WHERE drug_id = ?
      ORDER BY population ASC
    `)
    .all(drugId);
}

export function safetyJoin(database, drugId) {
  return database
    .prepare(`
      SELECT
        source.med_drug_id AS source_med_drug_id,
        source.generic_name AS source_generic_name,
        other.med_drug_id AS interacting_med_drug_id,
        other.generic_name AS interacting_generic_name,
        interaction.severity,
        interaction.clinical_effect,
        interaction.management
      FROM drugs AS source
      JOIN drug_interactions AS interaction
        ON interaction.drug_a_id = source.id
        OR interaction.drug_b_id = source.id
      JOIN drugs AS other
        ON other.id = CASE
          WHEN interaction.drug_a_id = source.id THEN interaction.drug_b_id
          ELSE interaction.drug_a_id
        END
      WHERE source.id = ?
        AND source.review_status = 'published'
        AND other.review_status = 'published'
      ORDER BY
        CASE interaction.severity
          WHEN 'contraindicated' THEN 1
          WHEN 'severe' THEN 2
          WHEN 'moderate' THEN 3
          ELSE 4
        END,
        other.generic_name ASC
    `)
    .all(drugId);
}

export function summarizeSeverity(rows) {
  const summary = {};
  for (const row of rows) {
    summary[row.severity] = (summary[row.severity] ?? 0) + 1;
  }

  return Object.fromEntries(
    Object.keys(SEVERITY_ORDER)
      .filter((severity) => summary[severity] > 0)
      .map((severity) => [severity, summary[severity]]),
  );
}

export function countDemoRows(database, medDrugId) {
  return database
    .prepare("SELECT COUNT(*) AS total FROM drugs WHERE med_drug_id = ?")
    .get(medDrugId).total;
}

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

export function run(options) {
  validateProjectFiles();

  const dbPath = resolve(options.db);
  if (options.reset) {
    resetDatabase(dbPath);
  }

  const database = connect(dbPath);
  try {
    initializeDatabase(database);
    console.log("Edubba Clone - CSE 310 SQL Relational Database Demo");
    console.log(`Database: ${dbPath}`);
    console.log("Data source: sql/schema.sql + sql/seed.sql");

    printDatabaseSummary(database);

    if (options.integrity) {
      printIntegrityReport(database);
    }

    if (options.list) {
      printDrugList(database);
    }

    printSearchReport(database, options.search, options.limit);

    if (options.write) {
      runCrudDemo(database, { commit: options.commit });
    } else {
      console.log(
        "\n4) CRUD: skipped. Use --write to run INSERT/UPDATE/SELECT/DELETE in a transaction.",
      );
    }
  } finally {
    database.close();
  }
}

const isCli = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;

if (isCli) {
  const options = parseArgs();
  if (options.help) {
    printHelp();
  } else {
    run(options);
  }
}
