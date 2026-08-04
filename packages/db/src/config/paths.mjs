import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentFile = fileURLToPath(import.meta.url);
const currentDir = dirname(currentFile);

export const ROOT_DIR = resolve(currentDir, "..", "..");
export const SCHEMA_FILE = join(ROOT_DIR, "sql", "schema.sql");
export const SEED_FILE = join(ROOT_DIR, "sql", "seed.sql");
export const DEFAULT_DB = join(ROOT_DIR, "data", "edubba_demo.sqlite");
