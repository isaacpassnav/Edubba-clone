# Overview

Edubba Clone is a small medical-reference learning project. The purpose is to
practice how a software engineer can model and display clinical information
using relational SQL, JavaScript, Node.js, JSON data, and browser DOM updates.

The real Edubba project is private and uses PostgreSQL/Supabase. This public
clone uses a local SQLite database so the code can be shared, executed, and
reviewed without exposing production code, secrets, or private data.

Module #1 SQL data comes from this repository:

- `sql/schema.sql`: creates the database tables.
- `sql/seed.sql`: inserts sample medication, dosage, and interaction data.
- `data/edubba_demo.sqlite`: generated local database file, ignored by Git.

Module #2 medication data comes from the private Edubba reference project and is
copied into this public repository as a safe JSON sample:

- `medications.json`: 5 medications imported from `D:\workDev\medex\packages\db\data\drugs.seed.json`.
- `diagnoses.json`: small CIE-11-style hierarchy for the recursion demo.

Module #1 demonstrates:

- SQL schema creation
- seed data loading
- medication search with `SELECT`
- related-table dosage lookup
- drug interaction safety report with `JOIN`
- CRUD operations: `INSERT`, `UPDATE`, `SELECT`, `DELETE`
- transaction rollback/commit
- foreign-key integrity checks
- automated tests with Node's built-in test runner

Module #2 demonstrates:

- a local Node.js server
- `medications.json` managed and served by the backend with richer clinical fields
- a frontend built with HTML, CSS, and JavaScript
- simplified Medex-style search UI with voice, barcode, and filter controls prepared for later sprints
- search-first medication results rendered as compact dynamic cards
- click-to-open medication detail profiles with expandable long sections
- `.filter()`, `.map()`, and `.find()` array methods
- Fuse.js fuzzy medication search
- recursive rendering of a CIE-11-style diagnosis hierarchy
- basic error handling for API loading, JSON parsing, static files, render failures, and missing fields

The video link for the assignment should be posted in Microsoft Teams.

Software Demo Video: https://www.youtube.com/watch?v=f3Z6WAYmK5Q

# Development Environment

Tools used:

- Visual Studio Code
- Git / GitHub
- Node.js 24
- SQLite through Node's built-in `node:sqlite` module
- Fuse.js loaded in the browser from a CDN
- Microsoft Teams for posting the video link

Programming language:

- JavaScript using ES modules (`.mjs`)

No third-party npm packages are required.

# How To Run

Use these commands from the repository root.

PowerShell on this machine blocks `npm.ps1`, so use `npm.cmd`:

```bash
npm.cmd run demo
npm.cmd run module2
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
npm run module2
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
| `npm.cmd run module2` | Starts the Module #2 local full-stack JavaScript app. |
| `npm.cmd run web` | Alias for the Module #2 local server. |
| `npm.cmd test` | Runs automated tests. |

# Module #2 JavaScript App

Run the local server:

```bash
npm.cmd run module2
```

Open the app:

```text
http://localhost:3000
```

Local API endpoints:

- `GET /api/health`
- `GET /api/medications`
- `GET /api/diagnoses`

The frontend uses `script.js` to fetch JSON data, search with Fuse.js, filter by
drug class, create compact result cards, and open a full medication profile when
the user clicks a card. The medication list starts empty until the user enters at
least two search characters, matching the intended Medex-style search workflow.
The UI is intentionally simple: a centered search box, recent searches, filter
toggle, and placeholder controls for voice and barcode features planned for later
sprints. Long clinical text sections use a `Mostrar mas` / `Mostrar menos`
control so the profile stays readable.

Each medication card includes identifiers and clinical fields such as ATC,
RxNorm, NDC, route, indications, contraindications, adverse effects, mechanism,
posology, interaction text, WHO essential status, and narrow therapeutic margin
status.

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
|-- index.html
|-- script.js
|-- style.css
|-- medications.json
|-- diagnoses.json
|-- server.mjs
|-- context.md
|-- sql
|   |-- schema.sql
|   `-- seed.sql
|-- src
|   `-- edubba-sql-demo.mjs
`-- tests
    |-- edubba-sql-demo.test.mjs
    `-- module2-data.test.mjs
```

# Useful Websites

* [CSE 310 W01 Portfolio Activity](https://byui-cse.github.io/cse310-ww-course/week01/activity_portfolio.html)
* [Node.js SQLite Documentation](https://nodejs.org/api/sqlite.html)
* [Node.js HTTP Documentation](https://nodejs.org/api/http.html)
* [SQLite Documentation](https://www.sqlite.org/docs.html)
* [Node.js Test Runner Documentation](https://nodejs.org/api/test.html)
* [Fuse.js Documentation](https://www.fusejs.io/)
