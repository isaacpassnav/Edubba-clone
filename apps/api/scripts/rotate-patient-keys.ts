/**
 * rotate-patient-keys.ts
 *
 * Re-cifra los campos sensibles de pacientes que están en una versión de clave
 * ANTERIOR a la activa, dejándolos todos en la clave activa. Permite ROTAR la
 * clave de cifrado SIN perder datos.
 *
 * PRECONDICIÓN: el keyring (PATIENT_ENCRYPTION_KEYS) debe contener TANTO la clave
 * vieja COMO la nueva, con la nueva como versión mayor (activa). Ej.:
 *   PATIENT_ENCRYPTION_KEYS="1:<clave_vieja_hex>,2:<clave_nueva_hex>"
 *
 * FLUJO DE ROTACIÓN SEGURO:
 *   1. Genera la clave nueva y añádela al keyring como v(N+1) — SIN quitar la vieja.
 *   2. Despliega ese keyring (Koyeb). Verifica con `pnpm patients:verify`.
 *   3. Corre este script en seco:  pnpm patients:rotate -- --dry-run
 *   4. Corre la rotación real:      pnpm patients:rotate
 *   5. Verifica de nuevo (`pnpm patients:verify`): todo debe quedar en la versión activa.
 *   6. Solo ENTONCES, opcionalmente, retira la clave vieja del keyring.
 *
 * SEGURIDAD: cada campo se descifra con su clave de versión y se re-cifra con la
 * activa, registro por registro. No imprime datos en claro. Idempotente: correrlo
 * dos veces no hace daño (lo ya rotado se omite).
 *
 * Uso (desde apps/api):
 *   pnpm patients:rotate            # aplica la rotación
 *   pnpm patients:rotate -- --dry-run   # solo reporta qué rotaría
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient } from "@prisma/client";
import {
  decryptField,
  encryptField,
  activeKeyVersion,
  storedKeyVersion,
} from "../src/patients/patient-crypto";

/** Campos cifrados a rotar por paciente. */
const ENC_FIELDS = [
  "full_name_enc",
  "birth_date_enc",
  "allergies_enc",
  "chronic_conditions_enc",
  "active_medication_enc",
  "notes_enc",
] as const;

const DRY_RUN = process.argv.includes("--dry-run");

async function main(): Promise<void> {
  const prisma = new PrismaClient();

  let active: number;
  try {
    active = activeKeyVersion();
  } catch {
    console.error("[rotate] No hay clave configurada (PATIENT_ENCRYPTION_KEY[S]). Aborta.");
    process.exit(1);
  }
  console.log(
    `[rotate] Versión ACTIVA: v${active}${DRY_RUN ? "  (DRY-RUN, sin cambios)" : ""}`,
  );

  const patients = await prisma.patient.findMany({
    select: {
      id: true,
      full_name_enc: true,
      birth_date_enc: true,
      allergies_enc: true,
      chronic_conditions_enc: true,
      active_medication_enc: true,
      notes_enc: true,
    },
  });

  let rotatedRows = 0;
  let rotatedFields = 0;
  let errored = 0;

  for (const p of patients) {
    // Determina los campos que están en una versión anterior a la activa.
    const updates: Record<string, string> = {};
    let rowHasOld = false;

    for (const field of ENC_FIELDS) {
      const value = p[field] as string | null;
      if (value === null) continue;
      const v = storedKeyVersion(value);
      if (v !== null && v < active) {
        rowHasOld = true;
        if (!DRY_RUN) {
          try {
            // Descifra con su clave de versión, re-cifra con la activa.
            updates[field] = encryptField(decryptField(value));
            rotatedFields += 1;
          } catch (err) {
            errored += 1;
            console.error(
              `  [ERROR] paciente ${p.id} · campo ${field}: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        } else {
          rotatedFields += 1;
        }
      }
    }

    if (!rowHasOld) continue;
    rotatedRows += 1;

    if (!DRY_RUN && Object.keys(updates).length > 0) {
      await prisma.patient.update({
        where: { id: p.id },
        data: { ...updates, enc_version: active },
      });
      console.log(`  [ROTADO] paciente ${p.id} (${Object.keys(updates).length} campos)`);
    } else if (DRY_RUN) {
      console.log(`  [DRY] paciente ${p.id} tiene campos en versión anterior`);
    }
  }

  console.log(`
[rotate] Resumen${DRY_RUN ? " (DRY-RUN)" : ""}:
  Pacientes ${DRY_RUN ? "que rotarían" : "rotados"}: ${rotatedRows}
  Campos ${DRY_RUN ? "a rotar" : "rotados"}:        ${rotatedFields}
  Errores:                  ${errored}
`);

  await prisma.$disconnect();
  process.exit(errored > 0 ? 1 : 0);
}

main().catch((err: unknown) => {
  console.error("[rotate] Error fatal:", err);
  process.exit(1);
});
