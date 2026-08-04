# Architecture

This repository mirrors the shape of the private Medex project while staying
small enough for the CSE 310 sprint assignments.

## Folders

- `apps/web`: local Node server and browser UI for the medication search demo.
- `packages/clinical`: TypeScript types, Zod schemas, and medication search logic.
- `packages/db`: SQL schema, seed data, JSON samples, and the SQLite demo code.
- `scripts`: repository maintenance scripts, such as the staged secret checker.
- `tooling`: shared TypeScript configuration.
- `.github`: lightweight CI for typechecking and tests.
- `.githooks`: optional local hooks for public-repo hygiene.

## Runtime

`npm start` runs `apps/web/server.ts`. The server reads public static files from
`apps/web/public` and validated sample data from `packages/db/data`.

## Secrets

Real `.env` files are ignored. Use `apps/web/.env.example` as the template for
future server or API integrations.

To enable the local secret check before commits:

```bash
git config core.hooksPath .githooks
```
