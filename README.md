# Edubba — Medical Intelligence Platform

Medical intelligence platform built from Lima with a LATAM/global vision.
Turborepo monorepo. Intelligent pharmacological reference
(multimodal medication search, interaction checker, offline-ready).

Software Demo Video: https://www.youtube.com/watch?v=VzRtBYmG1yE&t=159s

## What's included

- **Next.js 14 frontend** (`apps/web`): App Router, Tailwind, PWA, multimodal
  search (text, voice via Web Speech API, barcode via ZXing), clinical monographs,
  drug interactions, clinical calculators, and a vaccination module.
- **NestJS backend** (`apps/api`): Supabase auth, drug search with pg_trgm,
  interaction checker, ICD-11 (WHO API) diagnoses, patient encryption
  (AES-256-GCM), vaccination, anti-scraping quotas, Culqi payments, and Swagger
  at `/docs`.
- **Shared packages**: `packages/types` (TS contracts), `packages/ui`
  (shadcn/ui), `packages/db` (Prisma schema + Supabase client).
- **Security**: patient data encryption, Row-Level Security on Supabase, rate
  limiting, abuse bans, and pre-commit secret checks.

## Setup in 5 steps

Requirements: Node.js >= 22 and pnpm.

```bash
# 1. Install pnpm
npm install -g pnpm

# 2. Install workspace dependencies
pnpm install

# 3. Copy environment variables (safe placeholders)
cp apps/web/.env.example apps/web/.env
cp apps/api/.env.example apps/api/.env

# 4. Verify everything compiles
pnpm typecheck

# 5. Run web (:3000) + API (:3001) in parallel
pnpm dev
```

- Web: http://localhost:3000
- API docs (Swagger): http://localhost:3001/docs

> Note: the project is designed to run **locally**. Without real credentials,
> modules that depend on Supabase/WHO/Culqi respond with a graceful `503 Not
configured` instead of breaking startup.

## Structure

```text
edubba/
├── apps/
│   ├── web/      → Next.js 14 (App Router) + Tailwind — PWA, multimodal search
│   ├── api/      → NestJS + Swagger — drugs, interactions, ICD-11, patients
│   └── mobile/   → Expo (placeholder, Phase 2)
├── packages/
│   ├── ui/       → shared components (shadcn/ui base)
│   ├── db/       → Supabase client + Prisma schema + migrations + seed scripts
│   └── types/    → shared TypeScript contracts (@medex/types)
├── tooling/
│   ├── eslint/   → shared ESLint config
│   └── tsconfig/ → base tsconfigs (next, nest, react-library)
├── docs/
│   └── ARCHITECTURE.md
├── scripts/
│   └── check-secrets.mjs
├── .github/      → pnpm-based CI (typecheck + tests)
└── .githooks/    → local hygiene hooks (secret verification)
```

## Scripts

| Command                        | Action                         |
| ------------------------------ | ------------------------------ |
| `pnpm dev`                     | runs web + api in parallel     |
| `pnpm build`                   | builds the whole monorepo      |
| `pnpm lint`                    | ESLint across all packages     |
| `pnpm typecheck`               | `tsc --noEmit` across the repo |
| `pnpm test`                    | tests (Vitest)                 |
| `pnpm --filter @medex/web dev` | web only                       |
| `pnpm --filter @medex/api dev` | API only                       |

## Security

- Real `.env` files are ignored; only `.env.example` files are versioned.
- `scripts/check-secrets.mjs` prevents accidental secret commits.
- AES-256-GCM encryption for sensitive patient data.
- Rate limiting and anti-scraping on the API.

## Useful Websites

- [TypeScript Documentation](https://www.typescriptlang.org/docs/)
- [Next.js Documentation](https://nextjs.org/docs)
- [NestJS Documentation](https://docs.nestjs.com/)
- [Prisma Documentation](https://www.prisma.io/docs)
- [Zod Documentation](https://zod.dev/)
- [CSE 310 Course Activities](https://byui-cse.github.io/cse310-ww-course/)
