# Dockerfile de la API MEDEX (NestJS) para Koyeb / cualquier host de contenedores.
# IMPORTANTE: el build context debe ser la RAÍZ del monorepo (no apps/api),
# porque la API depende del workspace pnpm. En Koyeb: Dockerfile = apps/api/Dockerfile,
# build context/work directory = raíz del repo.

# ---------- Etapa de build ----------
FROM node:22-slim AS builder
# OpenSSL para que Prisma detecte la versión correcta (3.0.x) al generar el engine.
RUN apt-get update -y && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

# Copia el monorepo (filtrado por .dockerignore) e instala el workspace completo.
COPY . .
RUN pnpm install --frozen-lockfile

# Genera el cliente Prisma (motor nativo de Linux dentro del contenedor) y compila la API.
RUN pnpm --filter @medex/db exec prisma generate
RUN pnpm --filter @medex/api build

# ---------- Etapa de runtime ----------
FROM node:22-slim AS runner
# libssl/openssl 3.0 en runtime: el engine de Prisma (debian-openssl-3.0.x) lo necesita.
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

# Reusa el workspace ya instalado y compilado (incluye node_modules + cliente/motor Prisma).
COPY --from=builder /app /app

WORKDIR /app/apps/api
# Koyeb inyecta la variable PORT; la API la lee vía env.ts y escucha en 0.0.0.0.
EXPOSE 8000
CMD ["node", "dist/main.js"]
