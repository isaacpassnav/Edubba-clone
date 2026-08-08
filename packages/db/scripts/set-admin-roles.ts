/**
 * set-admin-roles.ts
 *
 * Asigna roles de administración a usuarios existentes de MEDEX.
 * - ADMIN_EMAIL: recibe is_admin = true (super admin; puede publicar/rechazar fichas).
 * - REVIEWER_EMAIL: recibe is_reviewer = true (médico revisor; puede sugerir cambios).
 *
 * SEGURIDAD:
 *   Los flags is_admin e is_reviewer NUNCA se asignan desde el cliente ni desde el
 *   flujo de registro. Este script es el único mecanismo formal para concederlos.
 *   Requiere acceso directo a la BD (DATABASE_URL) — solo debe ejecutarlo el DBA o
 *   el equipo de infraestructura.
 *
 * IDEMPOTENTE:
 *   Si ya tiene el flag correcto, el UPDATE es un no-op (sin error).
 *   Re-ejecutar N veces es seguro.
 *
 * Variables de entorno (en .env o en el shell):
 *   DATABASE_URL   → requerida (Prisma).
 *   ADMIN_EMAIL    → email del super admin (requerida).
 *   REVIEWER_EMAIL → email del médico revisor (requerida).
 *
 * Uso:
 *   ADMIN_EMAIL=admin@medex.io REVIEWER_EMAIL=dr.revisor@medex.io \
 *     NODE_OPTIONS=--use-system-ca tsx scripts/set-admin-roles.ts
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient } from "@prisma/client";

/**
 * Lee y valida las variables de entorno requeridas para este script.
 *
 * @returns par de emails: adminEmail y reviewerEmail
 * @throws Error si alguna variable falta o está vacía
 */
function readEnv(): { adminEmail: string; reviewerEmail: string } {
  const adminEmail = process.env["ADMIN_EMAIL"]?.trim();
  const reviewerEmail = process.env["REVIEWER_EMAIL"]?.trim();

  if (!adminEmail) {
    throw new Error(
      "Variable de entorno ADMIN_EMAIL requerida (email del super admin).",
    );
  }
  if (!reviewerEmail) {
    throw new Error(
      "Variable de entorno REVIEWER_EMAIL requerida (email del médico revisor).",
    );
  }
  return { adminEmail, reviewerEmail };
}

/**
 * Script principal: asigna is_admin e is_reviewer a los usuarios indicados.
 */
async function main(): Promise<void> {
  const { adminEmail, reviewerEmail } = readEnv();
  const prisma = new PrismaClient();

  try {
    console.log("[set-admin-roles] Iniciando asignación de roles...");
    console.log(`  ADMIN_EMAIL    = ${adminEmail}`);
    console.log(`  REVIEWER_EMAIL = ${reviewerEmail}`);

    // ── 1. Asignar is_admin al super admin ────────────────────────────────────
    const adminUser = await prisma.user.findUnique({
      where: { email: adminEmail },
      select: { id: true, email: true, is_admin: true },
    });

    if (adminUser === null) {
      console.error(
        `[set-admin-roles] ERROR: No se encontró usuario con email "${adminEmail}".`,
        "El usuario debe haberse registrado en MEDEX al menos una vez.",
      );
      process.exit(1);
    }

    if (adminUser.is_admin) {
      console.log(`  [SKIP] ${adminEmail} ya tiene is_admin = true.`);
    } else {
      await prisma.user.update({
        where: { id: adminUser.id },
        data: { is_admin: true },
      });
      console.log(`  [OK] is_admin = true asignado a ${adminEmail} (id: ${adminUser.id}).`);
    }

    // ── 2. Asignar is_reviewer al médico revisor ──────────────────────────────
    const reviewerUser = await prisma.user.findUnique({
      where: { email: reviewerEmail },
      select: { id: true, email: true, is_reviewer: true },
    });

    if (reviewerUser === null) {
      console.error(
        `[set-admin-roles] ERROR: No se encontró usuario con email "${reviewerEmail}".`,
        "El usuario debe haberse registrado en MEDEX al menos una vez.",
      );
      process.exit(1);
    }

    if (reviewerUser.is_reviewer) {
      console.log(`  [SKIP] ${reviewerEmail} ya tiene is_reviewer = true.`);
    } else {
      await prisma.user.update({
        where: { id: reviewerUser.id },
        data: { is_reviewer: true },
      });
      console.log(
        `  [OK] is_reviewer = true asignado a ${reviewerEmail} (id: ${reviewerUser.id}).`,
      );
    }

    console.log("[set-admin-roles] Completado.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("[set-admin-roles] Error fatal:", err);
  process.exit(1);
});
