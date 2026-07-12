# Overview

Edubba Clone is a small medical-reference database demo focused on relational
SQL design. The purpose is to practice how a software engineer can model
clinical information with tables, primary keys, foreign keys, constraints,
indexes, CRUD operations, and JOIN queries.

The real Edubba project is private and uses PostgreSQL/Supabase. This public
clone uses a local SQLite database so the code can be shared, executed, and
reviewed without exposing production code, secrets, or private data.

The data comes from this repository:

- `sql/schema.sql`: creates the database tables.
- `sql/seed.sql`: inserts sample medication, dosage, and interaction data.
- `data/edubba_demo.sqlite`: generated local database file, ignored by Git.

This project demonstrates:

- SQL schema creation
- seed data loading
- medication search with `SELECT`
- related-table dosage lookup
- drug interaction safety report with `JOIN`
- CRUD operations: `INSERT`, `UPDATE`, `SELECT`, `DELETE`
- transaction rollback/commit
- foreign-key integrity checks
- automated tests with Node's built-in test runner

The video link for the assignment should be posted in Microsoft Teams.

Software Demo Video: https://www.youtube.com/watch?v=f3Z6WAYmK5Q

# Development Environment

Tools used:

- Visual Studio Code
- Git / GitHub
- Node.js 24
- SQLite through Node's built-in `node:sqlite` module
- Microsoft Teams for posting the video link

Programming language:

- JavaScript using ES modules (`.mjs`)

No third-party npm packages are required.

# How To Run

Use these commands from the repository root.

PowerShell on this machine blocks `npm.ps1`, so use `npm.cmd`:

```bash
npm.cmd run demo
npm.cmd run demo -- --search warfarina
npm.cmd run demo -- --list
npm.cmd run demo -- --integrity
npm.cmd run demo -- --write
npm.cmd run demo -- --reset
npm.cmd test
```

Git Bash usually works with normal `npm`:

```bash
npm run demo
npm run demo -- --search warfarina
npm run demo -- --list
npm run demo -- --integrity
npm run demo -- --write
npm run demo -- --reset
npm test
```

You can also run the Node file directly:

```bash
node --no-warnings src/edubba-sql-demo.mjs
node --no-warnings src/edubba-sql-demo.mjs --write
```

# Main Scripts

| Command | Purpose |
| --- | --- |
| `npm.cmd run demo` | Builds/loads the local DB, searches ibuprofen, shows dosage and JOIN report. |
| `npm.cmd run demo -- --search warfarina` | Searches a different medication. |
| `npm.cmd run demo -- --list` | Lists the published medication catalog. |
| `npm.cmd run demo -- --integrity` | Runs a foreign-key integrity report. |
| `npm.cmd run demo -- --write` | Runs CRUD operations inside a transaction and rolls back. |
| `npm.cmd run demo -- --write --commit` | Runs CRUD and commits after deleting demo rows. |
| `npm.cmd run demo -- --reset` | Recreates the local SQLite database. |
| `npm.cmd test` | Runs automated tests. |

# What The CRUD Script Does

When `--write` is used, the script:

1. `INSERT`: creates a temporary medication.
2. `INSERT`: creates a dosage guide for that medication.
3. `UPDATE`: adds dosage details.
4. `SELECT`: reads the medication joined to the dosage guide.
5. `DELETE`: deletes the dosage guide.
6. `DELETE`: deletes the medication.
7. `ROLLBACK`: undoes the transaction by default.
8. `VERIFY`: confirms no temporary demo medication remains.

# Project Structure

```text
.
|-- README.md
|-- package.json
|-- sql
|   |-- schema.sql
|   `-- seed.sql
|-- src
|   `-- edubba-sql-demo.mjs
`-- tests
    `-- edubba-sql-demo.test.mjs
```

# Useful Websites

* [CSE 310 W01 Portfolio Activity](https://byui-cse.github.io/cse310-ww-course/week01/activity_portfolio.html)
* [Node.js SQLite Documentation](https://nodejs.org/api/sqlite.html)
* [SQLite Documentation](https://www.sqlite.org/docs.html)
* [Node.js Test Runner Documentation](https://nodejs.org/api/test.html)
