/**
 * verify-patient-encryption.ts
 *
 * Verifica que TODOS los campos cifrados de pacientes pueden descifrarse con el
 * keyring actualmente configurado (PATIENT_ENCRYPTION_KEYS / PATIENT_ENCRYPTION_KEY).
 * Es un "health check" del cifrado: ejecútalo después de configurar/cambiar la
 * clave para confirmar que NO perdiste acceso a ningún dato, ANTES de que sea tarde.
 *
 * NO muestra datos en claro: solo reporta cuántos campos descifran OK y, si alguno
 * falla, el id del paciente y el nombre del campo (nunca el valor).
 *
 * Uso (desde apps/api):
 *   pnpm patients:verify
 *   NODE_OPTIONS=--use-system-ca pnpm patients:verify   (si la red exige system CA)
 *
 * Lee la BD de DATABASE_URL y las claves del .env de apps/api.
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient } from "@prisma/client";
import {
  decryptNullable,
  activeKeyVersion,
  storedKeyVersion,
} from "../src/patients/patient-crypto";

/** Campos cifrados a verificar por paciente. */
const ENC_FIELDS = [
  "full_name_enc",
  "birth_date_enc",
  "allergies_enc",
  "chronic_conditions_enc",
  "active_medication_enc",
  "notes_enc",
] as const;

async function main(): Promise<void> {
  const prisma = new PrismaClient();

  let active: number;
  try {
    active = activeKeyVersion();
  } catch {
    console.error(
      "[verify] No hay clave de cifrado configurada (PATIENT_ENCRYPTION_KEY[S]). Aborta.",
    );
    process.exit(1);
  }
  console.log(`[verify] Versión de clave ACTIVA: v${active}`);

  const patients = await prisma.patient.findMany({
    select: {
      id: true,
      enc_version: true,
      full_name_enc: true,
      birth_date_enc: true,
      allergies_enc: true,
      chronic_conditions_enc: true,
      active_medication_enc: true,
      notes_enc: true,
    },
  });

  let okFields = 0;
  let failFields = 0;
  let needRotation = 0;
  const failures: { id: string; field: string }[] = [];
  const versionCount = new Map<number, number>();

  for (const p of patients) {
    let rowNeedsRotation = false;
    for (const field of ENC_FIELDS) {
      const value = p[field] as string | null;
      if (value === null) continue;

      // Contabiliza la versión embebida (para saber qué falta rotar).
      const v = storedKeyVersion(value);
      if (v !== null) {
        versionCount.set(v, (versionCount.get(v) ?? 0) + 1);
        if (v < active) rowNeedsRotation = true;
      }

      try {
        decryptNullable(value); // descarta el resultado: no mostramos datos
        okFields += 1;
      } catch {
        failFields += 1;
        failures.push({ id: p.id, field });
      }
    }
    if (rowNeedsRotation) needRotation += 1;
  }

  console.log(`\n[verify] Pacientes: ${patients.length}`);
  console.log(`[verify] Campos cifrados que descifran OK: ${okFields}`);
  console.log(`[verify] Campos por versión: ${
    [...versionCount.entries()].map(([v, n]) => `v${v}=${n}`).join(", ") || "(ninguno)"
  }`);
  console.log(`[verify] Pacientes con campos en versión anterior (a rotar): ${needRotation}`);

  if (failFields > 0) {
    console.error(`\n[verify] ⚠️  ${failFields} campos NO se pudieron descifrar:`);
    for (const f of failures) console.error(`  - paciente ${f.id} · campo ${f.field}`);
    console.error(
      "[verify] Revisa que el keyring incluya la(s) clave(s) de esas versiones.",
    );
  } else {
    console.log(`\n[verify] ✅ Todo el cifrado verificado: 0 fallos.`);
  }

  await prisma.$disconnect();
  process.exit(failFields > 0 ? 1 : 0);
}

main().catch((err: unknown) => {
  console.error("[verify] Error fatal:", err);
  process.exit(1);
});
