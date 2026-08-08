/**
 * seed-admin-accounts.ts
 *
 * Crea (o re-asegura) las cuentas DEDICADAS de super admin y médico revisor, y
 * REVIERTE los roles que se habían puesto en las cuentas demo de prueba.
 *
 * Flujo:
 *   1. Revierte is_admin/is_reviewer = false en las cuentas demo (demo@gmail.com,
 *      demopro@gmail.com) para que vuelvan a ser cuentas de demostración normales.
 *   2. Crea en Supabase Auth (admin API, email auto-confirmado) las dos cuentas
 *      dedicadas; si ya existen, recupera su uid.
 *   3. Upsert de la fila Prisma `users` con el rol correcto (is_admin / is_reviewer)
 *      y plan `ilimitado` (para que también puedan usar la app completa).
 *
 * SEGURIDAD: usa la SERVICE ROLE KEY (privilegiada). Solo se corre localmente por
 * el dueño. NUNCA exponer la key.
 *
 * Las credenciales se pasan por VARIABLES DE ENTORNO (nunca hardcodeadas, para no
 * commitear secretos):
 *   ADMIN_EMAIL, ADMIN_PASSWORD, REVIEWER_EMAIL, REVIEWER_PASSWORD
 *
 * Uso (desde packages/db):
 *   ADMIN_EMAIL=admin@medex.io ADMIN_PASSWORD=... REVIEWER_EMAIL=revisor@medex.io \
 *   REVIEWER_PASSWORD=... NODE_OPTIONS=--use-system-ca tsx scripts/seed-admin-accounts.ts
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient } from "@prisma/client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Lee una variable de entorno obligatoria.
 * @param name nombre de la variable
 * @returns su valor
 * @throws Error si falta
 */
function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || v.trim().length === 0) {
    throw new Error(
      `Falta la variable de entorno ${name}. Pasá ADMIN_EMAIL, ADMIN_PASSWORD, ` +
        `REVIEWER_EMAIL y REVIEWER_PASSWORD al ejecutar el script.`,
    );
  }
  return v;
}

/** Credenciales de las cuentas a crear, leídas del entorno (sin secretos en el repo). */
const ACCOUNTS = {
  admin: {
    email: requireEnv("ADMIN_EMAIL"),
    password: requireEnv("ADMIN_PASSWORD"),
    is_admin: true,
    is_reviewer: false,
  },
  reviewer: {
    email: requireEnv("REVIEWER_EMAIL"),
    password: requireEnv("REVIEWER_PASSWORD"),
    is_admin: false,
    is_reviewer: true,
  },
} as const;

/** Cuentas demo cuyos roles se revierten. */
const DEMO_EMAILS = ["demo@gmail.com", "demopro@gmail.com"];

const prisma = new PrismaClient();

/**
 * Obtiene el uid de un usuario de Supabase Auth por email, creándolo si no existe.
 *
 * @param admin cliente Supabase con service role
 * @param email correo de la cuenta
 * @param password contraseña inicial
 * @returns el uid del usuario de Auth
 */
async function ensureAuthUser(
  admin: SupabaseClient,
  email: string,
  password: string,
): Promise<string> {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.data.user) {
    return created.data.user.id;
  }
  // Ya existe (u otro error): buscar por email en la lista paginada.
  const msg = created.error?.message ?? "";
  if (!/already|registered|exists/i.test(msg)) {
    throw new Error(`createUser(${email}) falló: ${msg}`);
  }
  for (let page = 1; page <= 20; page += 1) {
    const list = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const found = list.data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (found) {
      // Re-confirma email y resetea password por si la cuenta existía sin confirmar.
      await admin.auth.admin.updateUserById(found.id, { password, email_confirm: true });
      return found.id;
    }
    if (list.data.users.length < 200) break;
  }
  throw new Error(`No se pudo crear ni encontrar el usuario ${email}.`);
}

/** Punto de entrada. */
async function main(): Promise<void> {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el .env.");
  }
  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Revertir roles en cuentas demo.
  const reverted = await prisma.user.updateMany({
    where: { email: { in: DEMO_EMAILS } },
    data: { is_admin: false, is_reviewer: false },
  });
  console.log(`Revertidas ${reverted.count} cuentas demo (is_admin/is_reviewer = false).`);

  // 2 + 3. Crear/asegurar cuentas dedicadas y su fila users con el rol.
  for (const acc of Object.values(ACCOUNTS)) {
    const uid = await ensureAuthUser(admin, acc.email, acc.password);
    await prisma.user.upsert({
      where: { id: uid },
      create: {
        id: uid,
        email: acc.email,
        role: "professional",
        plan: "ilimitado",
        trial_used: true,
        is_admin: acc.is_admin,
        is_reviewer: acc.is_reviewer,
      },
      update: {
        email: acc.email,
        is_admin: acc.is_admin,
        is_reviewer: acc.is_reviewer,
      },
    });
    console.log(
      `  ✓ ${acc.email} → ${acc.is_admin ? "ADMIN" : "REVISOR"} (uid ${uid.slice(0, 8)}…)`,
    );
  }

  console.log("\nCredenciales (cámbialas luego desde Configuración):");
  console.log(`  ADMIN    → ${ACCOUNTS.admin.email}    / ${ACCOUNTS.admin.password}`);
  console.log(`  REVISOR  → ${ACCOUNTS.reviewer.email} / ${ACCOUNTS.reviewer.password}`);
}

main()
  .catch((e: unknown) => {
    console.error("Error:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
