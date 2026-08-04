# Overview

Edubba Clone is a small medical reference project for CSE 310. The purpose is to
practice how a software engineer can model, validate, search, and display
clinical information using relational SQL, JavaScript, TypeScript, Node.js, JSON
data, and browser DOM updates.

The application runs a local Node.js backend and a browser frontend. The user can
search medications, filter by drug class, open a medication profile page, and see
clinical information loaded from JSON.

The repository is organized as a small monorepo inspired by the private Medex
project: `apps` contains runnable applications, `packages` contains shared
domain/data code, `scripts` contains maintenance utilities, and `tooling`
contains shared configuration.

Software Demo Video: https://www.youtube.com/watch?v=1Hb1FDhIw1Y

## Development Environment

- Visual Studio Code
- Git / GitHub
- Node.js 24
- JavaScript ES modules
- TypeScript
- HTML and CSS
- Fuse.js for fuzzy search
- Zod for runtime data validation
- tsx for running TypeScript directly in Node
- SQLite for the first SQL sprint
- npm workspaces, with a `pnpm-workspace.yaml` included for future alignment
  with the full Medex architecture

## How To Run

From the project root:

```bash
npm start
```

Then open:

```text
http://localhost:3000
```

To run the automated checks:

```bash
npm test
```

To run TypeScript validation:

```bash
npm run typecheck
```

If port `3000` is busy, use a different port:

```bash
$env:PORT=3001; npm start
```

## Current Features

- Local Node.js server for frontend and API routes.
- TypeScript server entry point in `apps/web/server.ts`.
- Strict TypeScript configuration in `tsconfig.json`.
- Runtime JSON validation with Zod before the API sends medication or diagnosis
  data.
- `packages/db/data/medications.json` with 5 sample medications imported from
  the private Medex reference project.
- Search-first UI inspired by the real Medex project.
- Reusable `layout.js` module for the app header, module navigation, user
  summary, mobile hamburger menu, and footer.
- Desktop/laptop header shows modules inline; smaller screens collapse modules
  into a hamburger menu.
- Responsive layout for phone, tablet, and desktop screen sizes.
- Voice search, barcode scan, and filter buttons prepared for future sprints.
- Intelligent fuzzy search, so a typo like `paracetal` can still find
  `Paracetamol`.
- Medication cards that open a separate profile page.
- Medication profile with identifiers, indications, contraindications,
  mechanism, posology, adverse effects, and interactions.
- Long medication sections use `Mostrar mas` / `Mostrar menos`.
- CIE-11 diagnosis hierarchy is still processed with recursion for the module
  requirement, but it is not shown as a main UI section.
- Safe `apps/web/.env.example` placeholders are included for future API/database
  integrations without exposing private credentials.
- `scripts/check-secrets.mjs` helps prevent real secrets from being committed.
- AES-256-GCM helper functions are included for sensitive application data.
  User passwords should be handled by an auth provider or password hashing, not
  stored as reversible text.

## Project Structure

```text
.
|-- apps
|   `-- web
|       |-- public
|       |   |-- index.html
|       |   |-- medication.html
|       |   |-- script.js
|       |   |-- detail.js
|       |   |-- layout.js
|       |   `-- style.css
|       |-- src
|       |   `-- config
|       |       `-- env.ts
|       |-- test
|       |   `-- module2-data.test.mjs
|       |-- .env.example
|       `-- server.ts
|-- docs
|   `-- ARCHITECTURE.md
|-- .github
|   `-- workflows
|       `-- ci.yml
|-- .githooks
|   `-- pre-commit
|-- packages
|   |-- clinical
|   |   |-- src
|   |   |   |-- search
|   |   |   |-- types
|   |   |   `-- validation
|   |   `-- test
|   `-- db
|       |-- data
|       |   |-- diagnoses.json
|       |   `-- medications.json
|       |-- sql
|       |   |-- schema.sql
|       |   `-- seed.sql
|       |-- src
|       `-- test
|-- scripts
|   `-- check-secrets.mjs
|-- tooling
|   `-- tsconfig
|-- package.json
|-- pnpm-workspace.yaml
|-- tsconfig.json
`-- turbo.json
```

## Useful Websites

- [Node.js Documentation](https://nodejs.org/api/)
- [TypeScript Documentation](https://www.typescriptlang.org/docs/)
- [Zod Documentation](https://zod.dev/)
- [Fuse.js Documentation](https://www.fusejs.io/)
- [SQLite Documentation](https://www.sqlite.org/docs.html)
- [CSE 310 Course Activities](https://byui-cse.github.io/cse310-ww-course/)

## Production Readiness

This public course repository runs with local JSON data by default so it can be
tested without private credentials. The production Medex-style architecture is
prepared through `apps/web/.env.example` and can be connected by providing real
secrets locally or in the deployment platform.

- Frontend deployment target: Vercel.
- Backend/API deployment target: Koyeb.
- Database and auth target: Supabase.
- Uptime monitoring: UptimeRobot can ping the health endpoint to keep the Koyeb
  service warm and reduce cold-start waiting time for users.
- Sensitive application data can be encrypted with AES-256-GCM using the
  clinical package helper. Real secrets and database URLs must stay outside Git.

Voice search, barcode scanning, and the production medication database are part
of the full Medex application path. This sprint keeps the local demo stable while
leaving those integrations ready through environment variables and modular code.
