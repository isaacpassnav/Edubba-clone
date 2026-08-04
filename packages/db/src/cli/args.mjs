import { DEFAULT_DB } from "../config/paths.mjs";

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
