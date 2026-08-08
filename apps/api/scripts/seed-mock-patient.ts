/**
 * seed-mock-patient.ts
 *
 * Crea un PACIENTE DE PRUEBA completo (datos ficticios) para validar el módulo
 * EHR-lite end-to-end: paciente + consentimiento + notas SOAP + mediciones de
 * escalas (con evolución para ver la gráfica). Los campos sensibles se cifran con
 * la clave del .env de apps/api (PATIENT_ENCRYPTION_KEY).
 *
 * IMPORTANTE: el mock se cifra con la clave de ESTE entorno. Pruébalo donde esa
 * clave esté activa (típicamente LOCAL). En prod, con otra clave, no descifraría.
 *
 * El paciente se crea bajo el `owner_user_id` del email indicado (debe tener el
 * módulo mental_health). Idempotente: borra el mock anterior del mismo owner.
 *
 * Uso (desde apps/api):
 *   pnpm patients:seed-mock                       # caso básico, owner demo@gmail.com
 *   pnpm patients:seed-mock -- --max              # caso EXTREMO (1 año, gráfica densa)
 *   pnpm patients:seed-mock -- --email otro@x.com # otro owner
 */

process.loadEnvFile(new URL("../.env", import.meta.url));
import { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import { encryptNullable } from "../src/patients/patient-crypto";

const MAX = process.argv.includes("--max");
const ALIAS = MAX ? "MOCK-MAXIMO-001" : "MOCK-PRUEBA-001";

/** Email del owner desde --email, o demo@gmail.com por defecto. */
function ownerEmail(): string {
  const i = process.argv.indexOf("--email");
  if (i !== -1 && process.argv[i + 1]) return process.argv[i + 1]!.trim();
  return "demo@gmail.com";
}

/** Fecha (Date) hace N días desde hoy. */
function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(12, 0, 0, 0);
  return d;
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const email = ownerEmail();

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, plan: true, profession: true, is_admin: true },
  });
  if (!user) {
    console.error(`[seed] No existe el usuario ${email}. Aborta.`);
    process.exit(1);
  }
  const owner = user.id;
  console.log(`[seed] Owner: ${email} (${owner})`);

  // ── Idempotencia: borra TODOS los mocks de este owner (ambos alias) para que
  //    quede SOLO el que se crea ahora. FK RESTRICT → borrar hijos primero.
  const prevs = await prisma.patient.findMany({
    where: {
      owner_user_id: owner,
      display_alias: { in: ["MOCK-PRUEBA-001", "MOCK-MAXIMO-001"] },
    },
    select: { id: true },
  });
  for (const prev of prevs) {
    await prisma.scaleMeasurement.deleteMany({ where: { med_patient_id: prev.id } });
    await prisma.sessionNote.deleteMany({ where: { med_patient_id: prev.id } });
    await prisma.patientConsent.deleteMany({ where: { med_patient_id: prev.id } });
    await prisma.patientAccessLog.deleteMany({ where: { med_patient_id: prev.id } });
    await prisma.patient.delete({ where: { id: prev.id } });
    console.log(`[seed] Mock anterior borrado (${prev.id}).`);
  }

  // ── Paciente (campos sensibles cifrados) ────────────────────────────────────
  const patient = await prisma.patient.create({
    data: {
      owner_user_id: owner,
      display_alias: ALIAS,
      full_name_enc: encryptNullable("Paciente de Prueba (ficticio)"),
      birth_date_enc: encryptNullable("1990-05-14"),
      allergies_enc: encryptNullable("Penicilina (rash). Sin otras conocidas."),
      chronic_conditions_enc: encryptNullable(
        "Trastorno depresivo mayor; trastorno de ansiedad generalizada.",
      ),
      active_medication_enc: encryptNullable("Sertralina 50 mg/día."),
      notes_enc: encryptNullable("Paciente FICTICIO creado por seed para pruebas del módulo."),
      sex: "female",
    },
    select: { id: true },
  });
  const pid = patient.id;

  await prisma.patientConsent.create({
    data: {
      med_patient_id: pid,
      owner_user_id: owner,
      consent_version: "v1-2026-06",
      consent_text_hash: createHash("sha256").update("v1-2026-06").digest("hex"),
      method: "verbal_in_session",
    },
  });

  /** Severidad textual PHQ-9 según rango estándar. */
  const sevPhq = (s: number): string =>
    s <= 4 ? "Mínima" : s <= 9 ? "Leve" : s <= 14 ? "Moderada" : s <= 19 ? "Moderadamente grave" : "Grave";
  /** Severidad textual GAD-7 según rango estándar. */
  const sevGad = (s: number): string =>
    s <= 4 ? "Mínima" : s <= 9 ? "Leve" : s <= 14 ? "Moderada" : "Grave";

  // Datos de notas y mediciones según el modo (básico vs extremo).
  let notes: {
    d: number; type: "primera_evaluacion" | "seguimiento" | "crisis" | "alta";
    s: string; o: string; a: string; p: string;
    // Riesgo opcional: rl=nivel, ri=ideación, rp=plan, rpa=intento previo, rn=detalle.
    rl?: "none" | "low" | "moderate" | "high";
    ri?: boolean; rp?: boolean; rpa?: boolean; rn?: string;
  }[];
  let phqScores: { d: number; s: number }[];
  let gadScores: { d: number; s: number }[];

  if (MAX) {
    // CASO EXTREMO: ~8 meses de seguimiento quincenal, con crisis y recaída.
    // PHQ-9 (0–27): grave → mejora → recaída/crisis → recuperación sostenida.
    const phq = [24, 26, 22, 19, 23, 16, 12, 18, 21, 14, 9, 6, 11, 7, 4, 2];
    const gad = [19, 20, 17, 14, 18, 12, 9, 13, 16, 10, 7, 5, 8, 4, 3, 2];
    // 16 puntos quincenales: día 224 (más antiguo) → 14 (más reciente).
    const days = phq.map((_, i) => 224 - i * 14);
    phqScores = phq.map((s, i) => ({ d: days[i]!, s }));
    gadScores = gad.map((s, i) => ({ d: days[i]!, s }));

    notes = [
      { d: 224, type: "primera_evaluacion",
        s: "Refiere ánimo muy bajo, insomnio, anhedonia y desesperanza marcada desde hace meses.",
        o: "Lúcida. Afecto deprimido, llanto fácil. Sin ideación suicida activa estructurada. PHQ-9 24, GAD-7 19.",
        a: "Episodio depresivo grave con ansiedad comórbida.",
        p: "Iniciar sertralina 50 mg/día, titular. Red de apoyo. Control en 2 semanas. Plan de seguridad.",
        rl: "moderate", ri: true, rp: false, rpa: false,
        rn: "Ideación pasiva ('no querer despertar'), sin plan ni intento previo. Factores protectores: hijos, apoyo familiar. Plan de seguridad acordado." },
      { d: 196, type: "seguimiento",
        s: "Sin mejoría; persiste insomnio y rumiación. Tolera la medicación.",
        o: "Afecto deprimido. PHQ-9 22.",
        a: "Respuesta insuficiente; ajustar dosis.",
        p: "Subir sertralina a 100 mg/día. Higiene del sueño. Control en 2 semanas.",
        rl: "low", ri: false, rp: false, rpa: false },
      { d: 140, type: "crisis",
        s: "Empeoramiento brusco tras evento estresante: ansiedad intensa, crisis de llanto, ideación suicida.",
        o: "Angustiada, hiperventilación. PHQ-9 23, GAD-7 18.",
        a: "Recaída/crisis ansioso-depresiva reactiva con ideación suicida.",
        p: "Contención. Reforzar plan de seguridad. Retirar acceso a medios. Añadir psicoterapia semanal. Control en 1 semana.",
        rl: "high", ri: true, rp: false, rpa: false,
        rn: "Ideación activa sin plan estructurado tras evento estresante. Sin intento previo. Se refuerza plan de seguridad, se retira acceso a medios y se cita en 1 semana. Contacto de emergencia entregado." },
      { d: 112, type: "seguimiento",
        s: "Estabilización progresiva. Retomó rutina parcial.",
        o: "Afecto algo más reactivo. PHQ-9 12, GAD-7 9.",
        a: "Mejoría tras la crisis. Buena adherencia.",
        p: "Mantener sertralina 100 mg + psicoterapia. Control en 3 semanas." },
      { d: 70, type: "seguimiento",
        s: "Mejoría sostenida del ánimo y el sueño. Recuperó interés en actividades.",
        o: "Afecto reactivo y congruente. PHQ-9 9, GAD-7 7.",
        a: "Remisión parcial.",
        p: "Continuar tratamiento. Espaciar controles." },
      { d: 28, type: "seguimiento",
        s: "Ánimo estable, funcional en trabajo y vida social. Sin ansiedad significativa.",
        o: "Eutímica. PHQ-9 4, GAD-7 3.",
        a: "Remisión.",
        p: "Mantener sertralina 6–12 meses más. Control en 6 semanas." },
      { d: 14, type: "alta",
        s: "Asintomática, satisfecha con su evolución. Sin recaídas.",
        o: "Eutímica, afecto pleno. PHQ-9 2, GAD-7 2.",
        a: "Remisión completa sostenida.",
        p: "Alta del seguimiento intensivo. Continuar medicación de mantenimiento. Control de control en 3 meses." },
    ];
  } else {
    // CASO BÁSICO: 8 semanas, mejoría simple.
    phqScores = [
      { d: 56, s: 20 }, { d: 42, s: 17 }, { d: 28, s: 14 }, { d: 14, s: 10 }, { d: 7, s: 6 },
    ];
    gadScores = [
      { d: 56, s: 15 }, { d: 28, s: 12 }, { d: 14, s: 8 }, { d: 7, s: 5 },
    ];
    notes = [
      { d: 56, type: "primera_evaluacion",
        s: "Refiere ánimo bajo, anhedonia y preocupación constante hace ~3 meses.",
        o: "Lúcida, colaboradora. Afecto restringido. PHQ-9 inicial 20, GAD-7 15.",
        a: "Episodio depresivo moderado-grave con ansiedad comórbida.",
        p: "Iniciar sertralina 50 mg/día. Psicoeducación. Control en 2 semanas." },
      { d: 28, type: "seguimiento",
        s: "Leve mejoría del sueño. Mantiene preocupación, menos intensa.",
        o: "Mejor contacto visual. PHQ-9 14, GAD-7 12.",
        a: "Respuesta parcial al tratamiento. Buena tolerancia.",
        p: "Mantener sertralina. Reforzar higiene del sueño. Control en 4 semanas." },
      { d: 7, type: "seguimiento",
        s: "Ánimo notablemente mejor. Retomó actividad social y ejercicio.",
        o: "Afecto reactivo y congruente. PHQ-9 6, GAD-7 5.",
        a: "Remisión parcial. Evolución favorable.",
        p: "Continuar sertralina. Espaciar controles a 6 semanas." },
    ];
  }

  // ── Notas SOAP ──────────────────────────────────────────────────────────────
  await prisma.sessionNote.createMany({
    data: notes.map((n) => ({
      med_patient_id: pid,
      owner_user_id: owner,
      session_date: daysAgo(n.d),
      note_type: n.type,
      subjective_enc: encryptNullable(n.s),
      objective_enc: encryptNullable(n.o),
      assessment_enc: encryptNullable(n.a),
      plan_enc: encryptNullable(n.p),
      diagnosis_code: "6A70.1",
      diagnosis_title: "Trastorno depresivo, episodio único, moderado",
      risk_level: n.rl ?? null,
      risk_ideation: n.ri ?? null,
      risk_plan: n.rp ?? null,
      risk_previous_attempt: n.rpa ?? null,
      risk_notes_enc: encryptNullable(n.rn),
    })),
  });

  // ── Mediciones de escalas ────────────────────────────────────────────────────
  await prisma.scaleMeasurement.createMany({
    data: [
      ...phqScores.map((m) => ({
        med_patient_id: pid,
        owner_user_id: owner,
        scale_id: "phq9",
        scale_name: "PHQ-9",
        score: m.s,
        max_score: 27,
        severity: sevPhq(m.s),
        measured_at: daysAgo(m.d),
      })),
      ...gadScores.map((m) => ({
        med_patient_id: pid,
        owner_user_id: owner,
        scale_id: "gad7",
        scale_name: "GAD-7",
        score: m.s,
        max_score: 21,
        severity: sevGad(m.s),
        measured_at: daysAgo(m.d),
      })),
    ],
  });

  console.log(`\n[seed] ✅ Paciente mock ${MAX ? "EXTREMO" : "básico"} creado.`);
  console.log(`[seed]   id: ${pid}`);
  console.log(`[seed]   ${notes.length} notas SOAP, ${phqScores.length} mediciones PHQ-9, ${gadScores.length} GAD-7.`);
  console.log(`[seed]   Pruébalo (logueado como ${email}) en: /pacientes/${pid}`);

  await prisma.$disconnect();
}

main().catch((err: unknown) => {
  console.error("[seed] Error fatal:", err);
  process.exit(1);
});
