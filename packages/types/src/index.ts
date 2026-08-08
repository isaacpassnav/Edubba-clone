/**
 * Tipos compartidos del dominio MEDEX (Fase 1 — Referencia Farmacológica).
 *
 * Este paquete es el contrato único entre `apps/api`, `apps/web` y los scripts
 * de ingesta. Mantener sincronizado con el schema Prisma de `@medex/db`.
 */

/** Países LATAM soportados para localización de nombres comerciales. */
export type Country = "PE" | "AR" | "CO" | "MX";

/** Severidad de una interacción farmacológica. */
export type InteractionSeverity =
  | "none"
  | "mild"
  | "moderate"
  | "severe"
  | "contraindicated";

/** Poblaciones para las que existe una guía de dosificación. */
export type DosagePopulation =
  | "adult"
  | "pediatric"
  | "elderly"
  | "renal"
  | "hepatic";

/** Clasificación de efectos adversos por frecuencia/gravedad. */
export type AdverseEffectClass = "common" | "rare" | "serious";

/** Modalidad usada en una búsqueda. */
export type SearchType = "text" | "voice" | "barcode";

/** Rol de un usuario en la plataforma. */
export type UserRole = "professional" | "student" | "admin";

/**
 * Plan de suscripción del usuario (todos de pago salvo el trial).
 * - `trial`: prueba de 7 días con acceso TOTAL (gating efectivo = `ilimitado`)
 *   mientras `trial_ends_at` esté en el futuro. Al expirar → degradado (solo
 *   `core` con cuota diaria). Ver `effectivePlan`.
 * - `estudiante`: núcleo (fármacos, calculadoras, escalas, interacciones). Sin cuota.
 * - `profesional`: estudiante + módulos premium de SU profesión.
 * - `ilimitado`: acceso a TODOS los módulos de TODAS las profesiones.
 */
export type Plan = "trial" | "estudiante" | "profesional" | "ilimitado";

/** Tiers de pago (excluye `trial`). Lo que el usuario puede comprar. */
export type PaidTier = "estudiante" | "profesional" | "ilimitado";

/** Intervalo de cobro de una suscripción. */
export type BillingInterval = "monthly" | "annual";

/**
 * Profesión de un usuario profesional. `psychologist` cubre el segmento de
 * salud mental (psicólogos y psiquiatras).
 */
export type Profession =
  | "nurse"
  | "physician"
  | "pharmacist"
  | "psychologist"
  | "other";

/**
 * Módulos funcionales de la plataforma. `core` es universal (todos lo ven);
 * los demás se gatean por plan + profesión.
 */
export type MedexModule = "core" | "nursing" | "mental_health" | "physician_ehr";

/**
 * Profesiones "dueñas" de cada módulo gateado (quién lo desbloquea con plan Pro).
 * `core` no tiene dueños porque es universal.
 */
const MODULE_OWNERS: Record<MedexModule, readonly Profession[]> = {
  core: [],
  nursing: ["nurse"],
  // Las escalas de tamizaje las usan las 3 profesiones clínicas que trabajamos.
  mental_health: ["psychologist", "physician", "nurse"],
  physician_ehr: ["physician"],
};

/**
 * Decide si un usuario puede acceder a un módulo.
 *
 * Reglas: `core` siempre (todos los planes pagados); `ilimitado` todo;
 * `profesional` solo los módulos premium de su profesión; `estudiante` y `trial`
 * solo `core`. Es la ÚNICA fuente de verdad de gating — la usan tanto la API
 * (autoridad) como la web (solo para mostrar/ocultar UI).
 *
 * IMPORTANTE: recibe el plan EFECTIVO. Para usuarios en trial activo, primero
 * resolver con `effectivePlan` (devuelve `ilimitado`) y pasar ese resultado aquí.
 *
 * @param plan plan EFECTIVO del usuario (ya resuelto por `effectivePlan`)
 * @param profession profesión del usuario (null para estudiantes/sin definir)
 * @param module módulo a evaluar
 * @returns `true` si el usuario puede acceder al módulo
 */
export function canAccessModule(
  plan: Plan,
  profession: Profession | null,
  module: MedexModule,
): boolean {
  if (module === "core") {
    return true;
  }
  if (plan === "ilimitado") {
    return true;
  }
  if (plan === "profesional" && profession !== null) {
    return MODULE_OWNERS[module].some((owner) => owner === profession);
  }
  // `estudiante` y `trial` (expirado) solo acceden a `core`.
  return false;
}

/**
 * Resuelve el plan EFECTIVO para gating, considerando el trial.
 *
 * Durante un trial activo (`plan === "trial"` y `trial_ends_at` en el futuro),
 * el usuario tiene acceso TOTAL → se evalúa como `ilimitado`. En cualquier otro
 * caso (trial expirado, o plan pagado) se devuelve el plan tal cual. Un trial
 * expirado queda como `trial` → `canAccessModule` lo limita a `core` (la cuota
 * diaria del estado degradado se aplica aparte, no es gating de módulo).
 *
 * @param plan plan almacenado del usuario
 * @param trialEndsAt fin del trial en ISO 8601, o null si no aplica
 * @param nowMs marca de tiempo actual en ms (inyectable para tests)
 * @returns el plan efectivo a usar en `canAccessModule`/`accessibleModules`
 */
export function effectivePlan(
  plan: Plan,
  trialEndsAt: string | null,
  nowMs: number,
): Plan {
  if (plan === "trial" && trialEndsAt !== null) {
    // Si `trialEndsAt` es inválido, getTime() es NaN y `NaN > nowMs` es false → no activa.
    const endMs = new Date(trialEndsAt).getTime();
    if (endMs > nowMs) {
      return "ilimitado";
    }
  }
  return plan;
}

/**
 * Indica si el usuario está en un trial ACTIVO (acceso total vigente).
 *
 * @param plan plan almacenado del usuario
 * @param trialEndsAt fin del trial en ISO 8601, o null
 * @param nowMs marca de tiempo actual en ms
 * @returns `true` si hay un trial vigente
 */
export function isTrialActive(
  plan: Plan,
  trialEndsAt: string | null,
  nowMs: number,
): boolean {
  return plan === "trial" && effectivePlan(plan, trialEndsAt, nowMs) === "ilimitado";
}

/** Todos los módulos existentes (para calcular los accesibles). */
const ALL_MODULES: readonly MedexModule[] = [
  "core",
  "nursing",
  "mental_health",
  "physician_ehr",
];

/**
 * Lista de módulos accesibles para un usuario, según su plan y profesión.
 *
 * @param plan plan del usuario
 * @param profession profesión del usuario (o null)
 * @returns módulos accesibles
 */
export function accessibleModules(
  plan: Plan,
  profession: Profession | null,
): MedexModule[] {
  return ALL_MODULES.filter((m) => canAccessModule(plan, profession, m));
}

/** Nombre comercial de un medicamento en un país concreto. */
export interface BrandName {
  country: Country;
  name: string;
}

/** Efecto adverso clasificado (modelo LEGACY plano, en uso por la data ya cargada). */
export interface AdverseEffect {
  description: string;
  classification: AdverseEffectClass;
}

/**
 * Frecuencia de un efecto adverso según la convención CIOMS/CIMA (ficha técnica
 * sección 4.8). Es ortogonal a la GRAVEDAD: un efecto puede ser raro Y grave.
 *   - muy_frecuente:  ≥ 1/10
 *   - frecuente:      ≥ 1/100 a < 1/10
 *   - poco_frecuente: ≥ 1/1.000 a < 1/100
 *   - rara:           ≥ 1/10.000 a < 1/1.000
 *   - muy_rara:       < 1/10.000
 *   - desconocida:    no estimable a partir de los datos
 */
export type AdverseEffectFrequency =
  | "muy_frecuente"
  | "frecuente"
  | "poco_frecuente"
  | "rara"
  | "muy_rara"
  | "desconocida";

/**
 * Efecto adverso individual dentro de un grupo de sistema/órgano.
 * `serious` marca la gravedad (independiente de la frecuencia).
 */
export interface AdverseEffectItem {
  description: string;
  frequency: AdverseEffectFrequency;
  serious: boolean;
}

/**
 * Grupo de efectos adversos por clase de sistema u órgano (SOC), p. ej.
 * "Trastornos gastrointestinales". Refleja la jerarquía de la ficha técnica 4.8.
 */
export interface AdverseEffectGroup {
  /** Sistema/órgano (SOC), p. ej. "Trastornos gastrointestinales". */
  system: string;
  /** Efectos de ese sistema, con su frecuencia y marca de gravedad. */
  effects: AdverseEffectItem[];
}

/**
 * Sección de posología por población (adultos, niños/adolescentes, edad
 * avanzada, insuficiencia renal/hepática). `population` es texto libre para
 * admitir matices de la ficha técnica sin un enum rígido.
 */
export interface PosologySection {
  /** Población destinataria, p. ej. "Adultos" o "Edad avanzada". */
  population: string;
  /** Pauta de dosificación para esa población. */
  text: string;
}

/**
 * Medicamento — entidad central de MEDEX.
 * Los nombres de campo siguen el schema Prisma de Fase 1 (ver docs/prompts.md 1.2).
 */
export interface Drug {
  id: string;
  med_drug_id: string;
  generic_name: string;
  brand_names: BrandName[];
  atc_code: string | null;
  rxnorm_id: string | null;
  digemid_id: string | null;
  ndc_code: string | null;
  mechanism: string | null;
  indications: string[];
  contraindications: string[];
  /** Efectos adversos LEGACY (plano). En uso por la data ya cargada. */
  adverse_effects: AdverseEffect[];
  pregnancy_category: string | null;
  lactation_safety: string | null;
  /** Posología (texto libre LEGACY, p. ej. ficha técnica CIMA 4.2). */
  posology: string | null;
  /** Información de interacciones (texto libre, p. ej. CIMA 4.5). */
  interactions_text: string | null;
  // ── Modelo ESTRUCTURADO (CIMA) — aditivo. NULL = aún no estructurado; el
  //    render cae a los campos LEGACY de arriba. Ver migración 0016. ──────────
  /** Efectos adversos agrupados por sistema/órgano con frecuencia y gravedad. */
  adverse_effect_groups: AdverseEffectGroup[] | null;
  /** Posología estructurada por población. */
  posology_sections: PosologySection[] | null;
  /** Embarazo (texto separado y con formato). NULL si no estructurado. */
  pregnancy: string | null;
  /** Lactancia (texto separado y con formato). NULL si no estructurado. */
  lactation: string | null;
  therapeutic_margin_narrow: boolean;
  drug_class: string | null;
  route_of_administration: string[];
  is_essential_who: boolean;
  /**
   * Clasificación psiquiátrica del fármaco.
   * NULL si no es un psicofármaco. Ejemplos: "Antidepresivo", "Antipsicótico",
   * "Ansiolítico", "Hipnótico/Sedante", "Psicoestimulante", "Estabilizador del ánimo".
   * Asignado por el script tag-psychotropics.ts (módulo mental_health).
   */
  psychotropic_class: string | null;
  /**
   * Inicio de acción terapéutica (ej. "2-4 semanas"). Solo psicofármacos
   * enriquecidos por enrich-psychotropics.ts; NULL en el resto.
   */
  onset_of_action: string | null;
  /** Semivida de eliminación (t½). Sustenta el riesgo de discontinuación. */
  half_life: string | null;
  /** Síndrome de discontinuación/retirada y su manejo. NULL si no aplica/no curado. */
  discontinuation_syndrome: string | null;
  /** Equivalencia de dosis (benzo→diazepam, antipsicótico→clorpromazina, etc.). */
  dose_equivalence: string | null;
  /** Controles requeridos (litemia, hemograma, QTc, tiroides/renal). */
  monitoring: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

/**
 * Representación slim de un psicofármaco para el endpoint
 * `GET /api/drugs/psychotropics` (módulo mental_health).
 *
 * Solo expone los campos necesarios para la UI de salud mental: identificador,
 * nombre genérico, clase psiquiátrica y código ATC. Evita transferir la ficha
 * completa (~100 registros ordenados por clase + nombre).
 */
export interface PsychotropicItem {
  /** UUID del fármaco (PK de la tabla drugs). */
  id: string;
  /** Nombre genérico en español (INN). */
  generic_name: string;
  /**
   * Clase psiquiátrica asignada por ATC o nombre genérico.
   * Siempre presente en este tipo (se filtra en la query; nunca null aquí).
   */
  psychotropic_class: string;
  /** Código ATC del nivel que corresponde (puede ser null para algunos seeds). */
  atc_code: string | null;
  /**
   * Semivida de eliminación (t½) como señal compacta para la card del listado.
   * El perfil psiquiátrico completo (5 campos) vive en la ficha. NULL si no curado.
   */
  half_life: string | null;
}

/**
 * Respuesta de `GET /api/drugs/psychotropics`.
 * Requiere plan Pro/Super con profesión compatible con `mental_health`
 * (`psychologist`, `physician`, `nurse`). Ver `canAccessModule`.
 */
export interface PsychotropicsResponse {
  /** Lista de psicofármacos ordenada por clase y luego por nombre genérico. */
  items: PsychotropicItem[];
}

/** Guía de dosificación para una población específica. */
export interface DosageGuide {
  id: string;
  drug_id: string;
  population: DosagePopulation;
  dose_min: number | null;
  dose_max: number | null;
  unit: string;
  frequency: string | null;
  route: string | null;
  special_notes: string | null;
  evidence_level: string | null;
}

/** Interacción entre dos fármacos. */
export interface DrugInteraction {
  id: string;
  drug_a_id: string;
  drug_b_id: string;
  severity: InteractionSeverity;
  mechanism: string | null;
  clinical_effect: string | null;
  management: string | null;
  evidence_source: "RxNorm" | "DrugBank" | "manual";
}

/** Usuario de la plataforma. */
export interface User {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  country: Country | null;
  profession: Profession | null;
  /** Universidad del usuario — solo para role='student'. Null para profesionales. */
  university: string | null;
  /** Plan de suscripción del usuario. */
  plan: Plan;
  created_at: string;
  updated_at: string;
}

/** Log de búsqueda anonimizado — NUNCA contiene user_id (privacidad). */
export interface SearchLog {
  id: string;
  query: string;
  search_type: SearchType;
  result_count: number;
  user_country: Country | null;
  created_at: string;
}

// --- Contratos de API ---

/** Uso de cuota de un usuario para el período actual. */
export interface UserUsage {
  /** Búsquedas utilizadas en el período actual. */
  used: number;
  /** Límite máximo de búsquedas (null = sin límite en plan Pro). */
  limit: number | null;
  /** Búsquedas restantes (null = sin límite en plan Pro). */
  remaining: number | null;
}

/**
 * Respuesta de GET /api/me — perfil del usuario autenticado con plan y cuota.
 * Requiere header `Authorization: Bearer <supabase_access_token>`.
 */
export interface MeResponse {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  profession: Profession | null;
  /** Universidad del usuario — solo presente para role='student'. */
  university: string | null;
  country: Country | null;
  /** Plan ALMACENADO del usuario (puede ser `trial`). El gating efectivo lo da `modules`. */
  plan: Plan;
  /** Fin del trial en ISO 8601, o null si el usuario no está/estuvo en trial. */
  trial_ends_at: string | null;
  /** `true` si hay un trial ACTIVO (acceso total vigente). Ver `isTrialActive`. */
  is_trial: boolean;
  usage: UserUsage;
  /** Módulos accesibles, calculados server-side con `accessibleModules(effectivePlan, ...)`. */
  modules: MedexModule[];
  /** Super admin: acceso completo al panel `/admin` (publicar, gestionar). */
  is_admin: boolean;
  /** Médico revisor: acceso acotado a la revisión de fichas (sugerir, no publicar). */
  is_reviewer: boolean;
}

/**
 * Estado del "CAPTCHA step-up" para renovar la cuota de búsqueda.
 * Acompaña al 429 y a la respuesta del endpoint de verificación.
 */
export interface CaptchaStepUpState {
  /**
   * `true` si el backend tiene Turnstile configurado (TURNSTILE_SECRET_KEY) y
   * puede verificar el desafío. Si es `false`, el frontend no ofrece el step-up.
   */
  available: boolean;
  /** Renovaciones por CAPTCHA ya consumidas hoy. */
  renewals_used: number;
  /** Tope de renovaciones por CAPTCHA al día (CAPTCHA_RENEWAL_MAX). */
  renewals_max: number;
}

/**
 * Error de cuota agotada (HTTP 429).
 * Devuelto por los endpoints de búsqueda cuando el usuario alcanzó su techo diario.
 */
export interface QuotaExceededError {
  error: "quota_exceeded";
  message: string;
  limit: number;
  used: number;
  /**
   * Estado del CAPTCHA step-up. Si `captcha.available` y `renewals_used < renewals_max`,
   * el frontend puede ofrecer un desafío Turnstile para renovar la cuota y reintentar.
   * Opcional por compatibilidad con respuestas previas a la feature.
   */
  captcha?: CaptchaStepUpState;
}

/**
 * Respuesta de POST /api/quota/verify-captcha (renovación de cuota por CAPTCHA).
 */
export interface CaptchaRenewalResponse {
  /**
   * Resultado del intento:
   * - "renewed": cuota renovada; el frontend puede reintentar la búsqueda.
   * - "captcha_failed": Turnstile rechazó el token; reintentar el desafío.
   * - "cap_reached": se alcanzó el tope de renovaciones del día.
   * - "not_needed": no había cuota consumida; reintentar la búsqueda directamente.
   */
  status: "renewed" | "captcha_failed" | "cap_reached" | "not_needed";
  /** Búsquedas usadas hoy. */
  used: number;
  /** Límite efectivo tras la renovación. */
  limit: number;
  /** Renovaciones consumidas hoy. */
  renewals_used: number;
  /** Tope de renovaciones por día. */
  renewals_max: number;
}

/**
 * Clases farmacológicas posibles en el módulo de Psicofármacos.
 * Útil para narrowing en la UI cuando se trabaja con `PsychotropicItem.psychotropic_class`.
 */
export type PsychotropicClass =
  | "Antidepresivo"
  | "Antipsicótico"
  | "Ansiolítico"
  | "Hipnótico/Sedante"
  | "Psicoestimulante"
  | "Estabilizador del ánimo";

/**
 * Filtros booleanos opcionales de `GET /api/drugs/search`.
 *
 * Cada filtro activo agrega una condición AND al WHERE del SQL.
 * Si ninguno se activa, el comportamiento es idéntico a la búsqueda sin filtros.
 *
 * - `essential`   → solo medicamentos esenciales OMS (`is_essential_who = true`).
 * - `nti`         → solo fármacos de margen terapéutico estrecho (`therapeutic_margin_narrow = true`).
 * - `psychotropic`→ solo psicofármacos (`psychotropic_class IS NOT NULL`).
 */
export interface DrugSearchFilters {
  /** Limita a medicamentos de la Lista Modelo de Medicamentos Esenciales OMS. */
  essential?: boolean;
  /** Limita a fármacos con margen terapéutico estrecho (NTI/NTD). */
  nti?: boolean;
  /** Limita a psicofármacos clasificados (psychotropic_class != null). */
  psychotropic?: boolean;
}

/** Parámetros de GET /api/drugs/search. */
export interface DrugSearchParams {
  q: string;
  type?: SearchType;
  country?: Country;
  /** Filtros booleanos opcionales que refinan la búsqueda (combinados con AND). */
  filters?: DrugSearchFilters;
}

/** Respuesta de GET /api/drugs/search. */
export interface DrugSearchResponse {
  results: Drug[];
  total: number;
  query_time_ms: number;
}

/** Un par de fármacos evaluado en el interaction checker. */
export interface InteractionPair {
  drug_a_id: string;
  drug_b_id: string;
  severity: InteractionSeverity;
  mechanism: string | null;
  clinical_effect: string | null;
  management: string | null;
}

/** Resumen del chequeo de interacciones. */
export interface InteractionSummary {
  total_pairs: number;
  severe_count: number;
  contraindicated_count: number;
}

/** Respuesta de POST /api/drugs/interactions. */
export interface InteractionCheckResponse {
  pairs: InteractionPair[];
  summary: InteractionSummary;
}

// ---------------------------------------------------------------------------
// Facturación / Pagos (Culqi) — contrato compartido web ↔ api
// ---------------------------------------------------------------------------

/**
 * Proveedor/medio de la suscripción.
 * - `culqi_card`: suscripción recurrente mensual con tarjeta (Culqi Subscriptions).
 * - `culqi_yape_oneoff`: cargo único Yape que otorga Pro por 30 días (no recurre).
 */
export type SubscriptionProvider = "culqi_card" | "culqi_yape_oneoff";

/**
 * Estado de una suscripción/pase de MEDEX.
 * - `pending_confirmation`: checkout aceptado, esperando confirmación del webhook.
 * - `active`: vigente (plan promovido a Pro).
 * - `past_due`: cobro recurrente falló; en periodo de gracia hasta `current_period_end`.
 * - `canceled`: cancelada (por el usuario o por Culqi tras reintentos fallidos).
 * - `expired`: pase Yape vencido (current_period_end < ahora) sin renovación.
 */
export type SubscriptionStatus =
  | "pending_confirmation"
  | "active"
  | "past_due"
  | "canceled"
  | "expired";

/** Medio de pago elegido por el usuario en el checkout. */
export type PaymentMethod = "card" | "yape";

/**
 * Request de `POST /api/billing/checkout`.
 * El cliente envía SOLO el token tokenizado por Culqi.js (public key) y el medio.
 * El monto y el plan se fijan SIEMPRE server-side (nunca desde el cliente).
 */
export interface CheckoutRequest {
  /** Token generado por Culqi.js en el frontend (`tkn_...`). */
  token_id: string;
  /** Medio de pago: tarjeta (recurrente) o Yape (pase único de 1 mes). */
  method: PaymentMethod;
  /** Tier que se compra. El backend deriva el monto y el plan Culqi del env, NUNCA del cliente. */
  tier: PaidTier;
  /**
   * Intervalo de cobro. `annual` solo aplica a tarjeta (Yape es pase de 1 mes).
   * El backend valida la combinación y deriva el plan Culqi correcto.
   */
  interval: BillingInterval;
}

/**
 * Respuesta de `POST /api/billing/checkout`.
 * `plan` puede seguir siendo `demo` si la confirmación es asíncrona (webhook);
 * el cliente debe refetchear `/api/me` o `/api/billing/subscription`.
 */
export interface CheckoutResponse {
  /** ID de suscripción Culqi (`sxn_...`); `null` para el pase Yape de un solo pago. */
  subscription_id: string | null;
  /** Estado resultante de la suscripción/pase. */
  status: SubscriptionStatus;
  /** Plan vigente del usuario tras el checkout (puede aún ser `demo` si es asíncrono). */
  plan: Plan;
}

/**
 * Vista de la suscripción del usuario — respuesta de `GET /api/billing/subscription`.
 * `null` cuando el usuario no tiene ninguna suscripción/pase (plan demo puro).
 */
export interface SubscriptionDTO {
  status: SubscriptionStatus;
  /** Plan objetivo de la suscripción (hoy siempre `pro`). */
  target_plan: Plan;
  provider: SubscriptionProvider;
  /** Fin del periodo pagado (ISO 8601); hasta esta fecha el plan se mantiene. */
  current_period_end: string | null;
  /** Monto en céntimos de la moneda (entero, sin float). */
  amount_cents: number;
  /** Moneda ISO 4217 (ej. "PEN"). */
  currency: string;
}

/** Respuesta de `POST /api/billing/cancel`. */
export interface CancelSubscriptionResponse {
  status: SubscriptionStatus;
  /** Hasta cuándo conserva Pro tras cancelar (ISO 8601). */
  current_period_end: string | null;
}

// ---------------------------------------------------------------------------
// Libro de Reclamaciones Virtual (INDECOPI) — contrato web ↔ api
// ---------------------------------------------------------------------------

/**
 * Tipo de registro en el Libro de Reclamaciones (distinción legal INDECOPI):
 * - `RECLAMO`: disconformidad con el bien/servicio contratado.
 * - `QUEJA`: malestar por la atención recibida (no con el servicio en sí).
 */
export type ComplaintType = "RECLAMO" | "QUEJA";

/** Estado de atención de un reclamo/queja. */
export type ComplaintStatus = "PENDIENTE" | "RESPONDIDO";

/** Tipo de documento de identidad del consumidor. */
export type ConsumerDocumentType = "DNI" | "CE";

/**
 * Request de `POST /api/complaints` — alta de un reclamo/queja.
 * Todos los campos de identificación del consumidor son obligatorios salvo
 * `claimed_amount_cents`. El servidor genera el correlativo y la fecha.
 */
export interface CreateComplaintRequest {
  type: ComplaintType;
  /** Nombre completo del consumidor. */
  full_name: string;
  document_type: ConsumerDocumentType;
  /** Número de documento (DNI/CE). */
  document_number: string;
  /** Domicilio del consumidor. */
  address: string;
  /** Teléfono de contacto. */
  phone: string;
  /** Correo electrónico de contacto. */
  email: string;
  /** Identificación del bien/servicio contratado. */
  service_description: string;
  /** Monto reclamado en céntimos PEN (opcional; null si no aplica). */
  claimed_amount_cents: number | null;
  /** Detalle del reclamo/queja. */
  detail: string;
  /** Pedido concreto del consumidor. */
  consumer_request: string;
}

/**
 * Constancia devuelta por `POST /api/complaints` y `GET /api/complaints/:codigo`.
 * Sirve como comprobante del registro (correlativo + fecha/hora).
 */
export interface ComplaintReceipt {
  /** Correlativo único (formato `MEDEX-AAAA-NNNNNN`). */
  codigo: string;
  /** Fecha y hora de registro en ISO 8601. */
  created_at: string;
  /** Estado de atención. */
  status: ComplaintStatus;
}

// ---------------------------------------------------------------------------
// Panel de administración — revisión de fichas (staging tipo control de versiones)
// ---------------------------------------------------------------------------

/**
 * Estado de publicación/revisión de un fármaco.
 * - `pending`: en revisión; OCULTO del público (no aparece en búsqueda/listas).
 * - `published`: aprobado y visible públicamente (default).
 * - `rejected`: descartado por el admin; oculto.
 */
export type DrugReviewStatus = "pending" | "published" | "rejected";

/**
 * Veredicto del médico revisor (no publica; solo sugiere). El super admin decide.
 * - `approved`: el revisor lo da por correcto.
 * - `changes`: el revisor propone cambios (guardados en su borrador `suggestion`).
 * - `rejected`: el revisor sugiere rechazar.
 */
export type ReviewerAction = "approved" | "changes" | "rejected";

/**
 * Contenido editable de una ficha (los campos que se curan/traducen y revisan).
 * Refleja el subconjunto traducible del `Drug`. Se versiona en la revisión.
 */
export interface DrugFichaContent {
  mechanism: string | null;
  indications: string[];
  contraindications: string[];
  adverse_effects: AdverseEffect[];
  posology: string | null;
  interactions_text: string | null;
  pregnancy_category: string | null;
  lactation_safety: string | null;
  // ── Modelo ESTRUCTURADO (CIMA) — opcional/aditivo. Cuando está presente, el
  //    revisor edita y se publica este modelo; los planos de arriba quedan como
  //    respaldo/legacy. Ver migración 0016. ─────────────────────────────────
  /** Efectos adversos agrupados por sistema/órgano (frecuencia + gravedad). */
  adverse_effect_groups?: AdverseEffectGroup[] | null;
  /** Posología por población. */
  posology_sections?: PosologySection[] | null;
  /** Embarazo (texto separado, con formato). */
  pregnancy?: string | null;
  /** Lactancia (texto separado, con formato). */
  lactation?: string | null;
}

/** Ítem de la lista de revisión (`GET /api/admin/reviews`). */
export interface DrugReviewItem {
  drug_id: string;
  generic_name: string;
  psychotropic_class: string | null;
  status: DrugReviewStatus;
  /** Veredicto del médico revisor, o null si aún no lo revisó. */
  reviewer_action: ReviewerAction | null;
  /** `true` si el médico dejó un borrador con cambios (`suggestion`). */
  has_suggestion: boolean;
  created_at: string;
}

/**
 * Detalle completo de una revisión (`GET /api/admin/reviews/:drugId`).
 * El super admin compara `proposed` (mi versión + bot) contra `suggestion`
 * (borrador del médico) — el "diff" — y decide qué publicar.
 */
export interface DrugReviewDetail {
  drug_id: string;
  generic_name: string;
  psychotropic_class: string | null;
  status: DrugReviewStatus;
  /** Texto fuente original en inglés (FDA), para comparar. */
  source_en: DrugFichaContent;
  /** Versión propuesta en español (curada por IA + bot médico). */
  proposed: DrugFichaContent;
  /** Borrador del médico revisor con sus ediciones, o null si no editó. */
  suggestion: DrugFichaContent | null;
  /** Alertas del bot revisor médico (mismatches, datos no verificados, omisiones). */
  reviewer_flags: string[];
  /** Veredicto y nota del médico revisor. */
  reviewer_action: ReviewerAction | null;
  reviewer_note: string | null;
  created_at: string;
}

/**
 * Request del médico revisor (`PUT /api/admin/reviews/:drugId/suggestion`).
 * Guarda su borrador editado + veredicto + nota. NO publica.
 */
export interface ReviewerSuggestionRequest {
  /** Ficha editada por el médico (su versión sugerida); null si solo da veredicto. */
  suggestion: DrugFichaContent | null;
  action: ReviewerAction;
  note: string | null;
}

/**
 * Request del super admin para publicar (`POST /api/admin/reviews/:drugId/publish`).
 * Elige qué versión aplicar a la ficha live y la publica.
 */
export interface PublishReviewRequest {
  /** Qué versión publicar: la propuesta, la sugerencia del médico, o una edición propia. */
  source: "proposed" | "suggestion" | "custom";
  /** Contenido a publicar cuando `source === "custom"` (edición del admin). */
  content?: DrugFichaContent;
}

// ---------------------------------------------------------------------------
// Propuestas de fármaco (revisión tipo control de versiones / "PR")
// ---------------------------------------------------------------------------
//
// A diferencia de DrugReview (flujo ENG→ESP, una sola sugerencia por fármaco),
// una DrugProposal soporta MUCHOS revisores: cada revisor propone sus cambios
// sobre un fármaco (o uno nuevo) como una "rama"; el super admin las revisa y
// aprueba (aplica al fármaco) o rechaza. Modelo: 1 propuesta pendiente por
// revisor por fármaco.

/**
 * Tipo de propuesta:
 * - `edit`     → editar la ficha de un fármaco existente.
 * - `new_drug` → proponer un fármaco nuevo (aún sin fila en `drugs`).
 */
export type DrugProposalKind = "edit" | "new_drug";

/**
 * Estado de una propuesta:
 * - `pending`  → esperando decisión del super admin.
 * - `approved` → aceptada y aplicada al fármaco.
 * - `rejected` → descartada por el admin.
 */
export type DrugProposalStatus = "pending" | "approved" | "rejected";

/**
 * Request del revisor para crear/actualizar su propuesta
 * (`POST /api/admin/proposals`). El `reviewer_id` se toma del JWT, no del body.
 *
 * Para `edit`: `drug_id` identifica el fármaco; `proposed_generic_name` se ignora.
 * Para `new_drug`: `drug_id` es null y `proposed_generic_name` es obligatorio.
 */
export interface CreateDrugProposalRequest {
  /** Tipo de propuesta. */
  kind: DrugProposalKind;
  /** Fármaco objetivo (UUID). Null cuando `kind === "new_drug"`. */
  drug_id: string | null;
  /** Nombre genérico propuesto para un fármaco nuevo. Null en `edit`. */
  proposed_generic_name: string | null;
  /** Contenido propuesto de la ficha. */
  content: DrugFichaContent;
  /** Comentario del revisor (contexto del cambio). */
  reviewer_note: string | null;
}

/**
 * Ítem de propuesta tal como lo consume la cola del admin y "mis propuestas".
 */
export interface DrugProposalItem {
  id: string;
  kind: DrugProposalKind;
  /** Fármaco objetivo, o null si es `new_drug`. */
  drug_id: string | null;
  /** Nombre del fármaco objetivo (existente) o el propuesto (new_drug). */
  drug_name: string | null;
  content: DrugFichaContent;
  reviewer_note: string | null;
  status: DrugProposalStatus;
  /** Etiqueta del revisor (nombre o email) para mostrar sin join. */
  reviewer_label: string | null;
  /** Nota del admin al resolver. */
  admin_note: string | null;
  /** Fecha de creación en ISO 8601. */
  created_at: string;
  /** Fecha de la decisión del admin en ISO 8601, o null si sigue pendiente. */
  decided_at: string | null;
}

/**
 * Request del super admin para resolver una propuesta
 * (`POST /api/admin/proposals/:id/resolve`).
 */
export interface ResolveDrugProposalRequest {
  /** Decisión: aprobar (aplica al fármaco) o rechazar. */
  status: Extract<DrugProposalStatus, "approved" | "rejected">;
  /** Nota opcional del admin con el contexto de su decisión. */
  admin_note: string | null;
}

// ---------------------------------------------------------------------------
// EHR-lite — Pacientes (Fase 2, módulo mental_health)
// ---------------------------------------------------------------------------
//
// Registro de paciente del PROFESIONAL (no es un usuario de la app). Datos de
// categoría especial (salud, Ley N° 29733): los campos sensibles se almacenan
// CIFRADOS (AES-256-GCM) en la API; aquí el contrato expone los valores YA
// descifrados (en PatientDetail) o solo los campos no sensibles (PatientSummary).
// Cada paciente pertenece a un único clínico (secreto profesional) y requiere
// consentimiento informado registrado antes de crearse.

/** Sexo del paciente (campo clínico de baja cardinalidad, no identifica por sí solo). */
export type PatientSex = "male" | "female" | "intersex" | "unknown";

/** Método por el que se obtuvo el consentimiento informado. */
export type ConsentMethod = "verbal_in_session" | "written_signed" | "digital";

/** Datos del consentimiento informado que acompañan la creación del paciente. */
export interface ConsentInput {
  /** Versión del texto de consentimiento aceptado (ej. "v1-2026-06"). */
  consent_version: string;
  /** Cómo se recogió el consentimiento. */
  method: ConsentMethod;
}

/**
 * Cuerpo para crear un paciente (`POST /api/patients`).
 * `display_alias` es el ÚNICO campo en claro mostrable en listas; el clínico
 * debe usar un alias/código, no datos que identifiquen directamente. El resto
 * de campos personales se cifran. El consentimiento es obligatorio.
 */
export interface CreatePatientInput {
  display_alias: string;
  full_name?: string | null;
  /** Fecha de nacimiento en ISO 8601 (YYYY-MM-DD). */
  birth_date?: string | null;
  sex?: PatientSex | null;
  allergies?: string | null;
  chronic_conditions?: string | null;
  active_medication?: string | null;
  notes?: string | null;
  consent: ConsentInput;
}

/** Cuerpo para editar un paciente (`PATCH /api/patients/:id`). Parcial, sin consentimiento. */
export type UpdatePatientInput = Partial<Omit<CreatePatientInput, "consent">>;

/** Ítem de la lista "Mis pacientes" — solo campos NO sensibles (sin descifrar). */
export interface PatientSummary {
  id: string;
  display_alias: string;
  sex: PatientSex | null;
  /** ISO 8601 si está archivado (soft-delete); null si activo. */
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  /** `true` si tiene al menos un consentimiento vigente. */
  has_consent: boolean;
}

/** Ficha completa del paciente (`GET /api/patients/:id`) — campos sensibles ya descifrados. */
export interface PatientDetail extends PatientSummary {
  full_name: string | null;
  birth_date: string | null;
  allergies: string | null;
  chronic_conditions: string | null;
  active_medication: string | null;
  notes: string | null;
}

// ---------------------------------------------------------------------------
// EHR-lite — Notas de sesión (SOAP) — Fase 2 Parte 2
// ---------------------------------------------------------------------------
//
// Nota clínica estructurada en formato SOAP (Subjetivo, Objetivo, Análisis,
// Plan) asociada a un paciente. Los 4 campos SOAP son datos de salud (Ley N°
// 29733) y se almacenan CIFRADOS (AES-256-GCM) en la API, igual que la ficha
// del paciente. Pertenecen al mismo clínico dueño del paciente (secreto
// profesional). El código CIE-11 vinculado NO se cifra (es referencia pública).

/** Tipo de sesión (plantilla de consulta). */
export type SessionNoteType =
  | "primera_evaluacion"
  | "seguimiento"
  | "crisis"
  | "alta";

/**
 * Nivel de riesgo suicida evaluado en la sesión (elemento de seguridad clave en
 * salud mental). `none` = sin riesgo identificado; null = no evaluado en la nota.
 */
export type SuicideRiskLevel = "none" | "low" | "moderate" | "high";

/**
 * Cuerpo para crear una nota de sesión (`POST /api/patients/:patientId/notes`).
 * Al menos uno de los 4 campos SOAP debe tener contenido (validado en la API).
 */
export interface CreateSessionNoteInput {
  /** Fecha de la sesión en ISO 8601 (YYYY-MM-DD). */
  session_date: string;
  note_type: SessionNoteType;
  subjective?: string | null;
  objective?: string | null;
  assessment?: string | null;
  plan?: string | null;
  /** Código CIE-11 vinculado (ej. "6A70.1"), referencia pública sin cifrar. */
  diagnosis_code?: string | null;
  /** Título del diagnóstico CIE-11, cacheado para mostrar sin re-consultar. */
  diagnosis_title?: string | null;
  // ── Evaluación de riesgo suicida (no cifrado salvo risk_notes) ──────────────
  /** Nivel de riesgo suicida; null = no evaluado en esta nota. */
  risk_level?: SuicideRiskLevel | null;
  /** Ideación suicida presente. */
  risk_ideation?: boolean | null;
  /** Plan suicida estructurado. */
  risk_plan?: boolean | null;
  /** Intento(s) de suicidio previo(s). */
  risk_previous_attempt?: boolean | null;
  /** Detalle del riesgo: factores, protectores, plan de seguridad (se cifra). */
  risk_notes?: string | null;
}

/** Cuerpo para editar una nota (`PATCH .../notes/:noteId`). Parcial. */
export type UpdateSessionNoteInput = Partial<CreateSessionNoteInput>;

/** Ítem de la lista de notas de un paciente — sin descifrar (campos SOAP omitidos). */
export interface SessionNoteSummary {
  id: string;
  med_patient_id: string;
  /** Fecha de la sesión en ISO 8601. */
  session_date: string;
  note_type: SessionNoteType;
  diagnosis_code: string | null;
  diagnosis_title: string | null;
  // ── Riesgo (estructurado, no cifrado) — visible en la lista para alertas ────
  risk_level: SuicideRiskLevel | null;
  risk_ideation: boolean | null;
  risk_plan: boolean | null;
  risk_previous_attempt: boolean | null;
  /** ISO 8601 si está archivada (soft-delete); null si activa. */
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Detalle completo de una nota (`GET .../notes/:noteId`) — SOAP ya descifrado. */
export interface SessionNoteDetail extends SessionNoteSummary {
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
  /** Detalle del riesgo (descifrado). */
  risk_notes: string | null;
}

// ---------------------------------------------------------------------------
// EHR-lite — Seguimiento de síntomas (mediciones de escalas) — Fase 2 Parte 3
// ---------------------------------------------------------------------------
//
// Registro longitudinal del puntaje de una escala clínica (PHQ-9, GAD-7, …) de
// un paciente a lo largo del tiempo, para graficar su evolución.
//
// DECISIÓN DE CIFRADO: el `score` (entero), `scale_id`, `severity` y
// `measured_at` NO se cifran — son datos estructurados necesarios para ordenar y
// graficar (cifrarlos los haría inservibles para el seguimiento). Quedan
// protegidos por RLS deny-by-default + ownership del clínico; además el nombre
// real del paciente está cifrado. SOLO la `note` libre se cifra (puede contener
// texto sensible). Mismo criterio que el campo `sex` del paciente.

/**
 * Cuerpo para registrar una medición (`POST /api/patients/:patientId/measurements`).
 */
export interface CreateScaleMeasurementInput {
  /** Id de la escala en el registro de MEDEX (ej. "phq9", "gad7"). */
  scale_id: string;
  /** Nombre legible de la escala, cacheado para mostrar sin lookup (ej. "PHQ-9"). */
  scale_name?: string | null;
  /** Puntaje total obtenido. */
  score: number;
  /** Puntaje máximo posible de la escala (contexto para la gráfica). */
  max_score?: number | null;
  /** Banda de severidad textual (ej. "moderada"), del resultado de la escala. */
  severity?: string | null;
  /** Fecha de la medición en ISO 8601 (YYYY-MM-DD). */
  measured_at: string;
  /** Nota libre opcional (se cifra). */
  note?: string | null;
}

/** Cuerpo para editar una medición (`PATCH .../measurements/:id`). Parcial. */
export type UpdateScaleMeasurementInput = Partial<CreateScaleMeasurementInput>;

/** Ítem de la lista de mediciones — la `note` (cifrada) se omite. */
export interface ScaleMeasurementSummary {
  id: string;
  med_patient_id: string;
  scale_id: string;
  scale_name: string | null;
  score: number;
  max_score: number | null;
  severity: string | null;
  /** Fecha de la medición en ISO 8601. */
  measured_at: string;
  /** ISO 8601 si está archivada (soft-delete); null si activa. */
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Detalle de una medición (`GET .../measurements/:id`) — con la nota descifrada. */
export interface ScaleMeasurementDetail extends ScaleMeasurementSummary {
  note: string | null;
}

// ---------------------------------------------------------------------------
// Demo requests — Solicita tu prueba (captura de leads)
// ---------------------------------------------------------------------------
//
// Flujo: el visitante llena el formulario público → se crea un `DemoRequest`
// con status "pendiente" → el admin lo revisa en el panel y actualiza el status
// → si se aprueba, el equipo crea la cuenta manualmente (Supabase invitación).
//
// El POST no expone datos del lead en la respuesta (solo { ok: true }) para no
// filtrar si un email ya existe. El admin accede a la lista completa.

/**
 * Estado de una solicitud de prueba durante su ciclo de vida de revisión.
 * - `pendiente`:  recién recibida, pendiente de revisión por el equipo.
 * - `contactado`: el equipo ya contactó al solicitante.
 * - `aprobado`:   se aprobó el acceso y se creó la cuenta.
 * - `rechazado`:  solicitud descartada (duplicada, spam, no cumple criterios).
 */
export type DemoRequestStatus =
  | "pendiente"
  | "contactado"
  | "aprobado"
  | "rechazado";

// ---------------------------------------------------------------------------
// Calendario de Vacunación (Fase 1 — módulo vaccination-schedule)
// ---------------------------------------------------------------------------
//
// Contrato compartido entre apps/api y apps/web para el módulo de calendario
// de vacunación PAI Perú (NTS 246-MINSA/DGIESP-2026) + fuentes complementarias.
// Los valores de los enums son idénticos a los definidos en schema.prisma para
// VaccineLifeCourse, VaccineDoseKind y VaccineScheduleStatus.

/**
 * Etapa del ciclo de vida en que aplica la vacuna.
 * El orden de la unión es el orden canónico de presentación en la UI.
 */
export type VaccineLifeCourse =
  | "prenatal"
  | "child"
  | "adolescent"
  | "young_adult"
  | "adult"
  | "older_adult"
  | "special_risk";

/** Tipo de dosis dentro del esquema de vacunación. */
export type VaccineDoseKind =
  | "primary"
  | "booster"
  | "single"
  | "annual"
  | "catch_up";

/**
 * Entrada del calendario de vacunación expuesta por la API PÚBLICA.
 *
 * `drug_id` es el UUID de la ficha farmacológica en el catálogo Edubba,
 * resuelto por la API a partir del id interno del biológico en una sola query batch.
 * Es `null` cuando el biológico no tiene ficha en el catálogo.
 *
 * NOTA DE PRIVACIDAD: este tipo es la respuesta de cara al usuario. Los campos
 * internos de curación (id de catálogo `med_drug_id`, banderas `ocr_flags`, notas
 * internas) NO se incluyen aquí — viven solo en la BD para el equipo y el revisor.
 */
export interface VaccineScheduleEntry {
  /** UUID de la fila en vaccine_schedule_entries. */
  id: string;
  /**
   * UUID de la ficha farmacológica en la tabla drugs, resuelto por la API.
   * Null si no hay ficha en el catálogo para este biológico.
   * El frontend usa este campo para construir el enlace `/medicamento/${drug_id}`.
   */
  drug_id: string | null;
  /** Slug temático del biológico (ej. "vacuna-bcg"). Agrupa dosis del mismo biológico. */
  vaccine_key: string;
  /** Nombre completo de la presentación del biológico para la UI. */
  vaccine_label: string;
  /** Etapa del ciclo de vida donde aplica. */
  life_course: VaccineLifeCourse;
  /** Subgrupo dentro de la etapa (ej. "Gestante"). Null si aplica a todos. */
  target_group: string | null;
  /** Descripción textual de la edad de aplicación (ej. "2 meses"). */
  age_label: string;
  /** Edad mínima en días. Null para etapas no basadas en días (prenatal). */
  age_min_days: number | null;
  /** Edad máxima en días. Null si sin límite superior. */
  age_max_days: number | null;
  /** Tipo de dosis. */
  dose_kind: VaccineDoseKind;
  /** Número de la dosis en la serie primaria. Null para dosis única o anual. */
  dose_number: number | null;
  /** Etiqueta de la dosis para la UI (ej. "1ra dosis", "Dosis Única"). */
  dose_label: string;
  /** Intervalo entre dosis de la serie (texto libre). Null si no aplica. */
  interval: string | null;
  /** Vía de administración abreviada (ej. "IM", "ID", "SC", "Oral"). Null si no especificada. */
  route: string | null;
  /** Volumen de la dosis (ej. "0.5 ml"). Null si no aplica. */
  dose_volume: string | null;
  /** Notas clínicas / advertencias / condiciones especiales. Null si ninguna. */
  notes: string | null;
  /** Si la dosis es condicional a un criterio clínico o epidemiológico. */
  is_conditional: boolean;
  /** Referencia de la fuente normativa (NTS, resolución ministerial, etc.). */
  source_ref: string;
  /** Indica si fue curada desde fuentes externas a la NTS 246. */
  is_externally_curated: boolean;
  /** Orden de visualización dentro del life_course (calculado por el seed). */
  sort_order: number;
}

/**
 * Grupo de entradas del calendario para un ciclo de vida.
 * El frontend renderiza una sección por cada grupo.
 */
export interface VaccinationScheduleGroup {
  /** Identificador del ciclo de vida (mismo valor que VaccineLifeCourse). */
  group: VaccineLifeCourse;
  /** Etiqueta legible en español para mostrar como encabezado de sección. */
  label: string;
  /** Entradas del calendario para este ciclo de vida, ordenadas por sort_order. */
  entries: VaccineScheduleEntry[];
}

/**
 * Respuesta de `GET /api/vaccination-schedule`.
 *
 * Array de grupos en orden canónico: prenatal → child → adolescent →
 * young_adult → adult → older_adult → special_risk. Los grupos sin entradas
 * publicadas se omiten del array.
 */
export type VaccinationScheduleResponse = VaccinationScheduleGroup[];

/** Estado de revisión de una entrada del calendario de vacunación. */
export type VaccineReviewStatus = "pending" | "published";

/**
 * Entrada del calendario para la vista del REVISOR/ADMIN (`GET /api/admin/vaccination-schedule`).
 *
 * A diferencia de `VaccineScheduleEntry` (pública), esta SÍ incluye los campos
 * internos de curación —`med_drug_id`, `internal_notes`, `ocr_flags`,
 * `review_status`— para que el equipo y el revisor médico los inspeccionen.
 * NUNCA debe usarse en endpoints públicos.
 */
export interface VaccineReviewEntry {
  /** UUID de la fila en vaccine_schedule_entries. */
  id: string;
  /** Slug temático del biológico (ej. "vacuna-bcg"). */
  vaccine_key: string;
  /** Nombre completo de la presentación del biológico. */
  vaccine_label: string;
  /** Etapa del ciclo de vida donde aplica. */
  life_course: VaccineLifeCourse;
  /** Subgrupo dentro de la etapa (ej. "Gestante"). Null si aplica a todos. */
  target_group: string | null;
  /** Descripción textual de la edad de aplicación. */
  age_label: string;
  /** Etiqueta de la dosis para la UI. */
  dose_label: string;
  /** Vía de administración abreviada. Null si no especificada. */
  route: string | null;
  /** Intervalo entre dosis de la serie. Null si no aplica. */
  interval: string | null;
  /** Id interno del biológico en el catálogo (ej. "MED-VACUNA-BCG"). Null si no tiene ficha. */
  med_drug_id: string | null;
  /** Observaciones PÚBLICAS (lo que ve el usuario final). Null si ninguna. */
  notes: string | null;
  /** Notas INTERNAS de curación/revisión (solo equipo/revisor). Null si ninguna. */
  internal_notes: string | null;
  /** Banderas internas del proceso de curación/OCR. Vacío si revisión limpia. */
  ocr_flags: string[];
  /** Si la dosis es condicional a un criterio clínico o epidemiológico. */
  is_conditional: boolean;
  /** Indica si fue curada desde fuentes externas a la NTS 246. */
  is_externally_curated: boolean;
  /** Referencia de la fuente normativa. */
  source_ref: string;
  /** Estado de revisión (pending|published). */
  review_status: VaccineReviewStatus;
  /** Orden de visualización dentro del life_course. */
  sort_order: number;
}

/**
 * Grupo de entradas para la vista del revisor, agrupadas por ciclo de vida.
 */
export interface VaccineReviewGroup {
  /** Identificador del ciclo de vida. */
  group: VaccineLifeCourse;
  /** Etiqueta legible en español. */
  label: string;
  /** Entradas de este ciclo de vida (incluye published y pending). */
  entries: VaccineReviewEntry[];
}

/**
 * Respuesta de `GET /api/admin/vaccination-schedule` (vista revisor/admin).
 * Array de grupos en orden canónico; incluye campos internos de curación.
 */
export type VaccineReviewResponse = VaccineReviewGroup[];

// ── Fichas de vacunas (módulo "Vacunas", Manual de Inmunizaciones MINSA) ───────

/**
 * Cuerpo de una sección de la ficha de vacuna. Discriminado por `kind`:
 * - "text": un párrafo.
 * - "list": viñetas (ej. contraindicaciones).
 * - "variants": tabla de columnas (ej. Pediátrica / Adulto) con filas etiquetadas.
 *
 * Modelo FLEXIBLE: cualquier sección del manual encaja en uno de estos tres tipos
 * sin cambiar el esquema de la base de datos.
 */
export type VaccineFichaSectionBody =
  | { kind: "text"; text: string }
  | { kind: "list"; items: string[] }
  | {
      kind: "variants";
      /** Encabezados de columna (ej. ["Pediátrica", "Adulto"]). */
      columns: string[];
      /** Filas; `label` opcional (ej. "Dosis"), `values` alineado con `columns`. */
      rows: { label: string | null; values: string[] }[];
    };

/**
 * Una sección de la ficha de vacuna (ej. "Composición", "Conservación").
 */
export interface VaccineFichaSection {
  /** Clave canónica (ej. "composicion") o custom para secciones extra. */
  key: string;
  /** Título visible (ej. "Composición"). */
  label: string;
  /** Cuerpo de la sección (texto | lista | variantes). */
  body: VaccineFichaSectionBody;
  /**
   * Marca opcional visible junto a la sección (ej. "Dato por verificar contra el
   * PDF"). `null`/ausente = sin marca.
   */
  flag?: string | null;
}

/**
 * Ficha COMPLETA de una vacuna, expuesta por la API pública del módulo "Vacunas".
 * NO incluye campos internos (internal_notes, review_status).
 */
export interface VaccineFicha {
  /** Slug del biológico (ej. "vacuna-bcg"). Enlaza con el Calendario. */
  vaccine_key: string;
  /** Nombre completo (ej. "Vacuna BCG (Bacilo de Calmette-Guérin)"). */
  name: string;
  /** Sigla/nombre corto (ej. "BCG"). Null si no aplica. */
  short_name: string | null;
  /** Referencia al manual (ej. "NTS N° 246-MINSA/DGIESP-2026, ítem 6.1.1"). */
  manual_ref: string;
  /** Secciones ordenadas de la ficha. */
  sections: VaccineFichaSection[];
}

/**
 * Ítem del listado de vacunas (`GET /api/vaccines`). Versión slim de la ficha.
 */
export interface VaccineFichaListItem {
  vaccine_key: string;
  name: string;
  short_name: string | null;
}

/** Respuesta de `GET /api/vaccines` (listado de vacunas publicadas). */
export type VaccineFichaListResponse = VaccineFichaListItem[];

/**
 * Respuesta de `GET /api/vaccines/by-drug/:medDrugId` — resuelve un biológico del
 * catálogo de fármacos (por su `med_drug_id`) a su ficha de vacuna publicada.
 * El frontend la usa para redirigir /medicamento/[id] de una vacuna a /vacunas/[key].
 */
export interface VaccineByDrugResponse {
  /** Slug de la ficha de vacuna correspondiente (ej. "vacuna-bcg"). */
  vaccine_key: string;
}

/**
 * Cuerpo del formulario público `POST /api/demo-requests`.
 * Email y nombre son obligatorios; profesión y mensaje son opcionales.
 * El servidor no devuelve el recurso creado (solo `{ ok: true }`).
 */
export interface DemoRequestInput {
  /** Dirección de email del solicitante. */
  email: string;
  /** Nombre completo del solicitante. */
  full_name: string;
  /** Profesión del solicitante (texto libre, ej. "Enfermero"). Opcional. */
  profession?: string;
  /** Mensaje libre del solicitante (motivación, contexto). Opcional. */
  message?: string;
}

/**
 * Solicitud de prueba tal como la devuelve `GET /api/demo-requests` (admin).
 * `created_at` es una cadena ISO 8601 (serializada desde `DateTime` de Prisma).
 */
export interface DemoRequest {
  id: string;
  email: string;
  full_name: string;
  profession: string | null;
  message: string | null;
  status: DemoRequestStatus;
  /** Fecha de creación en ISO 8601. */
  created_at: string;
}
