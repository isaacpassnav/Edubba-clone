import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_DB, SCHEMA_FILE, SEED_FILE } from "../config/paths.mjs";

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
