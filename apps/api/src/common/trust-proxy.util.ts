/**
 * Utilidad para configurar `trust proxy` de Express de forma segura y testeable.
 *
 * Se aísla en su propio módulo (en vez de vivir en main.ts) para poder probarla
 * sin ejecutar el bootstrap de la app (main.ts arranca el servidor al importarse).
 */

/**
 * Traduce el valor crudo de TRUST_PROXY al formato que espera Express
 * (`app.set('trust proxy', value)`).
 *
 * DISEÑO CONSERVADOR: cualquier valor no reconocido cae a `false` (no confiar),
 * el modo SEGURO (nunca interpreta el X-Forwarded-For de un cliente no confiable
 * como su IP real). Acepta:
 *   - "false" | "0" | ""  → false (no confiar en ningún proxy)
 *   - "true"              → true  (confiar en toda la cadena — NO recomendado en prod)
 *   - "1", "2", ...       → número de hops de confianza (lo habitual tras Koyeb)
 *
 * ⚠️ El número correcto de hops SOLO se confirma midiendo en prod con
 * GET /api/debug/ip (IP_DEBUG_ENABLED=true). Ver nota en env.ts (TRUST_PROXY).
 *
 * @param raw - valor de la variable de entorno TRUST_PROXY
 * @returns boolean o número de hops para `trust proxy` de Express
 */
export function parseTrustProxy(raw: string): boolean | number {
  const v = raw.trim().toLowerCase();
  if (v === "" || v === "false" || v === "0") return false;
  if (v === "true") return true;
  const n = Number(v);
  if (Number.isInteger(n) && n >= 1) return n;
  // Valor no reconocido (p. ej. una lista de subnets): degradar a no-confiar.
  // Express también acepta un CSV de IPs/subnets; si se necesita en el futuro,
  // ampliar aquí de forma explícita.
  return false;
}
