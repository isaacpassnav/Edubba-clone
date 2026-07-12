import { resolve } from "node:path";
import {
  connect,
  initializeDatabase,
  resetDatabase,
  validateProjectFiles,
} from "./db/connection.mjs";
import {
  printDatabaseSummary,
  printDrugList,
  printIntegrityReport,
  printSearchReport,
} from "./cli/output.mjs";
import { runCrudDemo } from "./services/crud-demo.mjs";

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
