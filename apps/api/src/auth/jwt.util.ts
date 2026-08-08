/**
 * Utilidad para verificar JWT de sesión de Supabase.
 *
 * Supabase firma los access tokens con **claves asimétricas** (ES256/RS256)
 * publicadas en el JWKS del proyecto:
 *   `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`
 *
 * Antes verificábamos con el secreto HS256 (`SUPABASE_JWT_SECRET`), pero los
 * proyectos modernos de Supabase usan firma asimétrica por defecto, por lo que
 * la verificación HS256 fallaba con 401. Aquí verificamos contra la clave
 * pública del JWKS (no requiere el secreto y soporta rotación de claves).
 *
 * Seguridad: `jose` exige declarar los algoritmos permitidos en la verificación
 * (ES256/RS256), lo que previene ataques de degradación de algoritmo
 * (p. ej. "alg: none" o forzar HS256 con la clave pública).
 */

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { Logger, UnauthorizedException } from "@nestjs/common";

/** Logger del módulo de verificación JWT (no expone detalle técnico al cliente). */
const logger = new Logger("JwtUtil");

/** Algoritmos asimétricos aceptados (Supabase firma con ES256; RS256 por compatibilidad). */
const ACCEPTED_ALGORITHMS = ["ES256", "RS256"] as const;

/** Claims estándar de un JWT de sesión de Supabase. */
interface SupabaseJwtPayload extends JWTPayload {
  /** Subject: auth.uid del usuario (UUID). En JWTPayload es `sub`. */
  email?: string;
  /**
   * Metadata de usuario escritos en signUp({ data: {...} }).
   * Nota de seguridad: estos valores vienen DEL CLIENTE y son controlados
   * por el usuario; deben sanitizarse antes de persistirlos (ver users.service).
   */
  user_metadata?: {
    full_name?: string;
    /** Rol enviado por el cliente en el registro ('professional' | 'student'). */
    role?: string;
    /** Profesión enviada en el registro (solo para professionals). */
    profession?: string;
    /** Universidad enviada en el registro (solo para students). */
    university?: string;
    [key: string]: unknown;
  };
}

/**
 * Claims relevantes para Edubba extraídos de un JWT de Supabase.
 * Se adjunta a `req.medexUser` por el guard de autenticación.
 *
 * ADVERTENCIA DE SEGURIDAD: los campos `role`, `profession` y `university`
 * provienen de `user_metadata`, que es escribible por el cliente en el
 * momento del signUp. Se transportan aquí como strings crudos y se deben
 * sanitizar/validar en la capa de servicio antes de persistir o usar.
 */
export interface MedexAuthClaims {
  /** UUID del usuario — coincide con `users.id` en la BD. */
  id: string;
  /** Email verificado del usuario. */
  email: string;
  /** Nombre completo si fue provisto en el signUp (user_metadata.full_name). */
  full_name: string | null;
  /**
   * Rol crudo del cliente (user_metadata.role). Puede ser cualquier string;
   * la validación y restricción de valores ocurre en UsersService.sanitizeProfile.
   */
  role: string | null;
  /**
   * Profesión cruda del cliente (user_metadata.profession). Solo tiene sentido
   * si el role sanitizado resulta 'professional'; de lo contrario se descarta.
   */
  profession: string | null;
  /**
   * Universidad cruda del cliente (user_metadata.university). Solo tiene sentido
   * si el role sanitizado resulta 'student'; de lo contrario se descarta.
   */
  university: string | null;
}

/**
 * Caché de JWKSets por URL. `createRemoteJWKSet` devuelve una función que
 * descarga y cachea las claves públicas (con cooldown y soporte de rotación),
 * por eso se reutiliza la misma instancia entre requests en lugar de recrearla.
 */
const jwksCache = new Map<
  string,
  ReturnType<typeof createRemoteJWKSet>
>();

/**
 * Normaliza la URL base de Supabase eliminando barras finales.
 *
 * @param supabaseUrl - URL base del proyecto (p. ej. https://xxx.supabase.co/)
 * @returns URL sin barra final
 */
function normalizeSupabaseUrl(supabaseUrl: string): string {
  return supabaseUrl.replace(/\/+$/, "");
}

/**
 * Construye la URL del JWKS de un proyecto Supabase.
 *
 * @param supabaseUrl - URL base del proyecto (p. ej. https://xxx.supabase.co)
 * @returns URL absoluta del endpoint JWKS
 */
function buildJwksUrl(supabaseUrl: string): string {
  const base = normalizeSupabaseUrl(supabaseUrl);
  return `${base}/auth/v1/.well-known/jwks.json`;
}

/**
 * Obtiene (o crea y cachea) el JWKSet remoto para la URL dada.
 *
 * @param jwksUrl - URL del endpoint JWKS
 * @returns función verificadora de claves de `jose`
 */
function getJwks(jwksUrl: string): ReturnType<typeof createRemoteJWKSet> {
  let jwks = jwksCache.get(jwksUrl);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(jwksUrl));
    jwksCache.set(jwksUrl, jwks);
  }
  return jwks;
}

/**
 * Verifica un JWT asimétrico de Supabase contra el JWKS del proyecto y extrae
 * los claims necesarios para Edubba.
 *
 * Lanza `UnauthorizedException` ante:
 * - Token malformado o con firma inválida.
 * - Token expirado.
 * - Claims `sub` o `email` ausentes.
 *
 * @param token - Bearer token crudo (sin el prefijo "Bearer ").
 * @param supabaseUrl - URL base del proyecto Supabase (SUPABASE_URL).
 * @returns claims extraídos del token verificado
 * @throws UnauthorizedException si el token es inválido o expirado
 */
export async function verifySupabaseJwt(
  token: string,
  supabaseUrl: string,
): Promise<MedexAuthClaims> {
  const base = normalizeSupabaseUrl(supabaseUrl);
  const jwks = getJwks(buildJwksUrl(supabaseUrl));

  let payload: SupabaseJwtPayload;
  try {
    // Defensa en profundidad: además de verificar la firma con el JWKS,
    // validamos issuer y audience para rechazar tokens de otros proyectos
    // Supabase que puedan compartir algoritmo o incluso claves similares.
    // - issuer: debe ser el endpoint Auth del proyecto específico.
    // - audience: Supabase emite "authenticated" para sesiones de usuario.
    const result = await jwtVerify(token, jwks, {
      algorithms: [...ACCEPTED_ALGORITHMS],
      issuer: `${base}/auth/v1`,
      audience: "authenticated",
    });
    payload = result.payload as SupabaseJwtPayload;
  } catch (err) {
    // jose lanza JWTExpired, JWSSignatureVerificationFailed, "alg not allowed", etc.
    // M1: NO exponer ese detalle técnico al cliente (revela la causa exacta del
    // rechazo y la librería usada). Se registra server-side para diagnóstico y
    // se devuelve un mensaje genérico (no se silencia la excepción).
    const reason = err instanceof Error ? err.message : "error desconocido";
    logger.warn(`Verificación JWT fallida: ${reason}`);
    throw new UnauthorizedException(
      "Autenticación fallida: token inválido o expirado.",
    );
  }

  if (!payload.sub || !payload.email) {
    throw new UnauthorizedException(
      "El token no contiene los claims requeridos (sub, email).",
    );
  }

  return {
    id: payload.sub,
    email: payload.email,
    full_name: payload.user_metadata?.full_name ?? null,
    // Campos de perfil opcionales: se leen como strings crudos y se transportan
    // a UsersService para ser sanitizados. NO aplicar lógica de negocio aquí.
    role: payload.user_metadata?.role ?? null,
    profession: payload.user_metadata?.profession ?? null,
    university: payload.user_metadata?.university ?? null,
  };
}
