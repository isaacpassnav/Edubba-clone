/**
 * Cifrado de campos sensibles de paciente (EHR-lite, Ley N° 29733).
 *
 * Usa AES-256-GCM (cifrado autenticado: confidencialidad + integridad) de
 * `node:crypto` nativo — sin dependencias externas. Cada cifrado genera un IV
 * aleatorio de 12 bytes (nunca se reutiliza con la misma clave en GCM) y un auth
 * tag de 16 bytes que detecta cualquier manipulación del ciphertext en la BD.
 *
 * KEYRING MULTI-CLAVE (para rotación sin pérdida de datos):
 *   El sistema soporta varias claves a la vez, cada una con un número de versión.
 *   - La clave de MAYOR versión es la ACTIVA: cifra todo lo nuevo.
 *   - Para descifrar, se usa la clave que corresponde a la versión EMBEBIDA en el
 *     propio dato (primer segmento del formato), no la activa.
 *   Esto permite añadir una clave nueva (v2) y rotar gradualmente sin que lo
 *   cifrado con la v1 deje de poder leerse. Ver docs/cifrado-pacientes.md y el
 *   script rotate-patient-keys.ts.
 *
 * FORMATO DE ALMACENAMIENTO (una sola columna TEXT):
 *   "v" version ":" base64(iv) ":" base64(ciphertext) ":" base64(authTag)
 *   ej. "v1:Zm9v...:YmFy...:dGFn..."
 *   COMPAT: los datos creados antes del keyring no llevan el prefijo "vN:" (3
 *   segmentos) y se asumen versión 1.
 *
 * CONFIGURACIÓN (env):
 *   - PATIENT_ENCRYPTION_KEYS: "1:hex,2:hex,..." (keyring explícito; precede).
 *   - PATIENT_ENCRYPTION_KEY:  una sola clave = versión 1 (compat).
 *   Si no hay ninguna, `loadKeyring()` lanza ServiceUnavailableException → el
 *   módulo de pacientes responde 503 (no se opera sin cifrado).
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import { loadApiEnv } from "../env";

/** Algoritmo de cifrado autenticado. */
const ALGORITHM = "aes-256-gcm";
/** Longitud del IV en bytes (recomendado para GCM). */
const IV_LENGTH = 12;
/** Longitud del auth tag en bytes. */
const AUTH_TAG_LENGTH = 16;

/** Error de dominio: el descifrado falló (clave equivocada, dato corrupto o manipulado). */
export class PatientDecryptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatientDecryptError";
  }
}

/** Un anillo de claves: mapa version → Buffer(32 bytes), con la versión activa. */
interface Keyring {
  /** Claves por número de versión. */
  keys: Map<number, Buffer>;
  /** Versión activa (la de mayor número): la que cifra lo nuevo. */
  activeVersion: number;
}

/**
 * Carga el keyring desde el entorno.
 *
 * Precedencia: `PATIENT_ENCRYPTION_KEYS` (keyring explícito) > `PATIENT_ENCRYPTION_KEY`
 * (clave única = versión 1). La versión activa es la de mayor número.
 *
 * @returns el keyring con sus claves y la versión activa
 * @throws ServiceUnavailableException si no hay ninguna clave configurada
 */
function loadKeyring(): Keyring {
  const env = loadApiEnv();
  const keys = new Map<number, Buffer>();

  if (env.PATIENT_ENCRYPTION_KEYS) {
    // Formato validado en env.ts: "version:hex,version:hex,...".
    for (const entry of env.PATIENT_ENCRYPTION_KEYS.split(",")) {
      const [verStr, hex] = entry.split(":") as [string, string];
      keys.set(Number.parseInt(verStr, 10), Buffer.from(hex, "hex"));
    }
  } else if (env.PATIENT_ENCRYPTION_KEY) {
    // Compat: una sola clave es la versión 1.
    keys.set(1, Buffer.from(env.PATIENT_ENCRYPTION_KEY, "hex"));
  }

  if (keys.size === 0) {
    throw new ServiceUnavailableException(
      "El módulo de pacientes no está configurado (falta la clave de cifrado).",
    );
  }

  const activeVersion = Math.max(...keys.keys());
  return { keys, activeVersion };
}

/**
 * Obtiene la clave de una versión concreta del keyring.
 *
 * @param version número de versión a buscar
 * @returns el Buffer de 32 bytes de esa versión
 * @throws PatientDecryptError si la versión no está en el keyring actual
 */
function getKeyForVersion(version: number): Buffer {
  const { keys } = loadKeyring();
  const key = keys.get(version);
  if (!key) {
    throw new PatientDecryptError(
      `No hay clave para la versión ${version} en el keyring actual.`,
    );
  }
  return key;
}

/**
 * Cifra un texto plano con la clave ACTIVA del keyring (AES-256-GCM).
 *
 * @param plaintext texto a cifrar
 * @returns string `vN:base64(iv):base64(ciphertext):base64(authTag)`
 * @throws ServiceUnavailableException si no hay clave configurada
 */
export function encryptField(plaintext: string): string {
  const { keys, activeVersion } = loadKeyring();
  const key = keys.get(activeVersion) as Buffer;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [
    `v${activeVersion}`,
    iv.toString("base64"),
    ciphertext.toString("base64"),
    authTag.toString("base64"),
  ].join(":");
}

/**
 * Descifra un valor producido por `encryptField`, usando la clave de la versión
 * embebida en el propio dato.
 *
 * @param stored string `vN:base64(iv):base64(ct):base64(tag)` (o el formato
 *        legacy de 3 segmentos sin versión, que se asume v1)
 * @returns el texto plano original
 * @throws ServiceUnavailableException si no hay clave configurada
 * @throws PatientDecryptError si el formato es inválido, falta la versión en el
 *         keyring, o el dato fue manipulado
 */
export function decryptField(stored: string): string {
  const segments = stored.split(":");

  // Resuelve versión + partes criptográficas según el formato.
  let version: number;
  let ivB64: string;
  let ctB64: string;
  let tagB64: string;

  if (segments.length === 4 && segments[0]!.startsWith("v")) {
    // Formato con versión: "vN:iv:ct:tag".
    version = Number.parseInt(segments[0]!.slice(1), 10);
    [, ivB64, ctB64, tagB64] = segments as [string, string, string, string];
    if (!Number.isInteger(version) || version < 1) {
      throw new PatientDecryptError("Versión de cifrado inválida.");
    }
  } else if (segments.length === 3) {
    // Formato legacy (sin versión) → versión 1.
    version = 1;
    [ivB64, ctB64, tagB64] = segments as [string, string, string];
  } else {
    throw new PatientDecryptError("Formato de dato cifrado inválido.");
  }

  const key = getKeyForVersion(version);

  try {
    const iv = Buffer.from(ivB64, "base64");
    const ciphertext = Buffer.from(ctB64, "base64");
    const authTag = Buffer.from(tagB64, "base64");

    if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
      throw new PatientDecryptError("IV o auth tag con longitud inválida.");
    }

    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(), // lanza si el authTag no valida (dato manipulado)
    ]);
    return plaintext.toString("utf8");
  } catch (err) {
    if (err instanceof PatientDecryptError) {
      throw err;
    }
    // No incluimos el ciphertext ni detalles criptográficos en el mensaje.
    throw new PatientDecryptError("No se pudo descifrar el dato del paciente.");
  }
}

/**
 * Cifra un valor que puede ser null/undefined (campos opcionales del paciente).
 *
 * @param value texto a cifrar, o null/undefined
 * @returns el valor cifrado, o null si la entrada era null/undefined/vacía
 */
export function encryptNullable(
  value: string | null | undefined,
): string | null {
  if (value === null || value === undefined || value.length === 0) {
    return null;
  }
  return encryptField(value);
}

/**
 * Descifra un valor que puede ser null (columna `*_enc` sin valor).
 *
 * @param stored valor cifrado almacenado, o null
 * @returns el texto plano, o null si la entrada era null
 */
export function decryptNullable(stored: string | null): string | null {
  if (stored === null) {
    return null;
  }
  return decryptField(stored);
}

/**
 * Devuelve la versión de clave ACTIVA del keyring (la que cifraría ahora mismo).
 * Usado por el script de rotación para saber el objetivo de re-cifrado.
 *
 * @returns el número de versión activa
 * @throws ServiceUnavailableException si no hay clave configurada
 */
export function activeKeyVersion(): number {
  return loadKeyring().activeVersion;
}

/**
 * Extrae la versión de cifrado embebida en un valor almacenado (sin descifrar).
 * Útil para auditar/seleccionar registros a rotar. Formato legacy → 1.
 *
 * @param stored valor cifrado
 * @returns la versión embebida, o null si el formato no es reconocible
 */
export function storedKeyVersion(stored: string): number | null {
  const segments = stored.split(":");
  if (segments.length === 4 && segments[0]!.startsWith("v")) {
    const v = Number.parseInt(segments[0]!.slice(1), 10);
    return Number.isInteger(v) && v >= 1 ? v : null;
  }
  if (segments.length === 3) {
    return 1;
  }
  return null;
}
