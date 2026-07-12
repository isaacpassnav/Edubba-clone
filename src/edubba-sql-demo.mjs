import { pathToFileURL } from "node:url";
import { parseArgs, printHelp } from "./cli/args.mjs";
import { run } from "./app.mjs";

export { parseArgs, printHelp } from "./cli/args.mjs";
export { run } from "./app.mjs";
export {
  connect,
  createTempDatabasePath,
  initializeDatabase,
  resetDatabase,
  validateProjectFiles,
} from "./db/connection.mjs";
export {
  countDemoRows,
  dosageGuidesForDrug,
  foreignKeyViolations,
  listPublishedDrugs,
  safetyJoin,
  searchDrugs,
  tableCounts,
} from "./db/queries.mjs";
export { summarizeSeverity } from "./domain/severity.mjs";
export { runCrudDemo } from "./services/crud-demo.mjs";

const isCli = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;

if (isCli) {
  const options = parseArgs();
  if (options.help) {
    printHelp();
  } else {
    run(options);
  }
}
