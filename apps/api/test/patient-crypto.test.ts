/**
 * Tests unitarios de patient-crypto.ts (AES-256-GCM).
 *
 * Estrategia de mock: `loadApiEnv` se reemplaza con un stub que devuelve un
 * entorno mínimo válido, con una clave de cifrado de 32 bytes fija (hex de 64
 * chars). Esto evita que la validación de Zod rechace el proceso de test por
 * variables de entorno faltantes (SUPABASE_URL, CULQI_*, etc.).
 *
 * La clave usada en los tests es SOLO para testing — nunca en producción.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { ServiceUnavailableException } from "@nestjs/common";

// ---------------------------------------------------------------------------
// Clave de prueba: 32 bytes en hex (64 chars) — valor constante y determinista.
// ---------------------------------------------------------------------------
const TEST_KEY_HEX = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

// ---------------------------------------------------------------------------
// Mock del módulo env — DEBE declararse antes del import de patient-crypto para
// que Vitest intercepte el require en tiempo de carga del módulo.
// ---------------------------------------------------------------------------
vi.mock("../src/env", () => ({
  loadApiEnv: vi.fn(() => ({
    PATIENT_ENCRYPTION_KEY: TEST_KEY_HEX,
    PORT: 3001,
    NODE_ENV: "test",
  })),
}));

// Importamos DESPUÉS del mock para que el módulo ya vea el stub.
import {
  encryptField,
  decryptField,
  encryptNullable,
  decryptNullable,
  PatientDecryptError,
} from "../src/patients/patient-crypto";
import { loadApiEnv } from "../src/env";

// ---------------------------------------------------------------------------
// Helper: fuerza el mock a devolver PATIENT_ENCRYPTION_KEY undefined.
// ---------------------------------------------------------------------------
/**
 * Reconfigura el mock de loadApiEnv para simular clave ausente.
 * @param key valor de PATIENT_ENCRYPTION_KEY a inyectar (undefined = clave ausente)
 */
function setMockKey(key: string | undefined): void {
  vi.mocked(loadApiEnv).mockReturnValue({
    PATIENT_ENCRYPTION_KEY: key,
    PORT: 3001,
    NODE_ENV: "test",
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

// Restauramos la clave correcta antes de cada test para aislarlos.
beforeEach(() => {
  setMockKey(TEST_KEY_HEX);
});

// ===========================================================================
describe("encryptField / decryptField — round-trip", () => {
  it("recupera el texto plano ASCII después de cifrar y descifrar", () => {
    const plaintext = "metformina 500mg";
    const cipher = encryptField(plaintext);
    expect(decryptField(cipher)).toBe(plaintext);
  });

  it("recupera texto con tildes, ñ y caracteres especiales (UTF-8)", () => {
    const plaintext = "Paciente con diagnóstico de depresión — noño";
    const cipher = encryptField(plaintext);
    expect(decryptField(cipher)).toBe(plaintext);
  });

  it("recupera texto con emoji (Unicode plano 4-bytes)", () => {
    const plaintext = "Alerta crítica: warfarina + AAS ⚠️";
    const cipher = encryptField(plaintext);
    expect(decryptField(cipher)).toBe(plaintext);
  });

  it("recupera texto largo (> 1 KB)", () => {
    const plaintext = "a".repeat(2048);
    const cipher = encryptField(plaintext);
    expect(decryptField(cipher)).toBe(plaintext);
  });

  it("encryptNullable recupera el texto plano", () => {
    const plaintext = "ibuprofeno 400mg";
    const cipher = encryptNullable(plaintext);
    expect(cipher).not.toBeNull();
    expect(decryptField(cipher!)).toBe(plaintext);
  });
});

// ===========================================================================
describe("encryptNullable / decryptNullable — valores vacíos o nulos", () => {
  it("encryptNullable(null) devuelve null", () => {
    expect(encryptNullable(null)).toBeNull();
  });

  it("encryptNullable(undefined) devuelve null", () => {
    expect(encryptNullable(undefined)).toBeNull();
  });

  it("encryptNullable('') devuelve null (cadena vacía tratada como ausente)", () => {
    expect(encryptNullable("")).toBeNull();
  });

  it("decryptNullable(null) devuelve null", () => {
    expect(decryptNullable(null)).toBeNull();
  });

  it("decryptNullable de valor cifrado real devuelve el original", () => {
    const original = "warfarina 5mg";
    const stored = encryptField(original);
    expect(decryptNullable(stored)).toBe(original);
  });
});

// ===========================================================================
describe("Seguridad del ciphertext", () => {
  it("el ciphertext NO contiene el texto plano en claro", () => {
    const plaintext = "amoxicilina secreto";
    const cipher = encryptField(plaintext);
    // El ciphertext puede estar en base64; verificamos que la cadena serializada
    // no contenga el plaintext de ninguna forma.
    expect(cipher).not.toContain(plaintext);
    // Formato con versión: [vN, iv, ciphertext, tag]. El ct es la parte [2].
    const parts = cipher.split(":");
    expect(parts).toHaveLength(4);
    const decoded = Buffer.from(parts[2]!, "base64").toString("utf8");
    expect(decoded).not.toBe(plaintext);
  });

  it("el formato tiene 4 partes 'vN:iv:ct:tag' separadas por ':'", () => {
    const cipher = encryptField("test");
    const parts = cipher.split(":");
    expect(parts).toHaveLength(4);
    // La primera parte es el marcador de versión (ej. "v1").
    expect(parts[0]).toMatch(/^v\d+$/);
    // El resto son base64 no vacío.
    parts.slice(1).forEach((p) => expect(p.length).toBeGreaterThan(0));
  });

  it("dos cifrados del mismo plaintext producen ciphertexts distintos (IV único)", () => {
    const plaintext = "mismo texto de prueba";
    const cipher1 = encryptField(plaintext);
    const cipher2 = encryptField(plaintext);
    // Los IVs aleatorios garantizan que el resultado sea diferente.
    expect(cipher1).not.toBe(cipher2);
  });
});

// ===========================================================================
describe("Detección de manipulación y formato inválido", () => {
  it("alterar 1 byte del ciphertext (parte [2]) lanza PatientDecryptError", () => {
    const cipher = encryptField("dato crítico paciente");
    const parts = cipher.split(":");
    // Formato vN:iv:ct:tag → el ciphertext es la parte [2].
    const ctBuf = Buffer.from(parts[2]!, "base64");
    ctBuf[0] = ctBuf[0]! ^ 0xff; // flip de todos los bits del primer byte
    const tampered = [parts[0], parts[1], ctBuf.toString("base64"), parts[3]].join(":");
    expect(() => decryptField(tampered)).toThrow(PatientDecryptError);
  });

  it("alterar el auth tag (parte [3]) lanza PatientDecryptError", () => {
    const cipher = encryptField("dato con auth tag");
    const parts = cipher.split(":");
    const tagBuf = Buffer.from(parts[3]!, "base64");
    tagBuf[0] = tagBuf[0]! ^ 0x01;
    const tampered = [parts[0], parts[1], parts[2], tagBuf.toString("base64")].join(":");
    expect(() => decryptField(tampered)).toThrow(PatientDecryptError);
  });

  it("formato sin los 2 ':' requeridos lanza PatientDecryptError", () => {
    expect(() => decryptField("soloUnaParteBase64")).toThrow(PatientDecryptError);
  });

  it("formato con solo un ':' (2 partes) lanza PatientDecryptError", () => {
    expect(() => decryptField("parte1:parte2")).toThrow(PatientDecryptError);
  });

  it("formato con más de 2 ':' (4+ partes) lanza PatientDecryptError", () => {
    // Un dato corrupto con 4 partes no debe pasar silenciosamente.
    expect(() => decryptField("a:b:c:d")).toThrow(PatientDecryptError);
  });
});

// ===========================================================================
describe("Keyring multi-clave (rotación)", () => {
  const KEY_V1 = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  const KEY_V2 = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100";

  /** Configura el mock con un keyring explícito (PATIENT_ENCRYPTION_KEYS). */
  function setKeyring(value: string | undefined): void {
    vi.mocked(loadApiEnv).mockReturnValue({
      PATIENT_ENCRYPTION_KEYS: value,
      PORT: 3001,
      NODE_ENV: "test",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  }

  it("cifra con la versión ACTIVA (mayor número del keyring)", () => {
    setKeyring(`1:${KEY_V1},2:${KEY_V2}`);
    const cipher = encryptField("dato nuevo");
    expect(cipher.split(":")[0]).toBe("v2");
  });

  it("descifra un dato v1 aunque la activa sea v2 (rotación sin pérdida)", () => {
    // Ciframos con SOLO la v1 activa...
    setKeyring(`1:${KEY_V1}`);
    const cipherV1 = encryptField("ficha antigua");
    expect(cipherV1.split(":")[0]).toBe("v1");
    // ...añadimos la v2 (ahora activa) y el v1 debe seguir descifrándose.
    setKeyring(`1:${KEY_V1},2:${KEY_V2}`);
    expect(decryptField(cipherV1)).toBe("ficha antigua");
    // Y lo nuevo se cifra con v2.
    expect(encryptField("ficha nueva").split(":")[0]).toBe("v2");
  });

  it("falla si la versión del dato ya no está en el keyring", () => {
    setKeyring(`1:${KEY_V1}`);
    const cipherV1 = encryptField("dato v1");
    // Retiramos la v1 y dejamos solo v2: el dato v1 ya no puede descifrarse.
    setKeyring(`2:${KEY_V2}`);
    expect(() => decryptField(cipherV1)).toThrow(PatientDecryptError);
  });

  it("formato legacy de 3 segmentos (sin versión) se asume v1", () => {
    // Simula un dato pre-keyring: iv:ct:tag sin prefijo de versión.
    setKeyring(`1:${KEY_V1}`);
    const cipher = encryptField("dato"); // v1:iv:ct:tag
    const legacy = cipher.split(":").slice(1).join(":"); // quita "v1:" → iv:ct:tag
    expect(decryptField(legacy)).toBe("dato");
  });
});

// ===========================================================================
describe("Clave ausente — ServiceUnavailableException", () => {
  it("encryptField lanza ServiceUnavailableException cuando PATIENT_ENCRYPTION_KEY es undefined", () => {
    setMockKey(undefined);
    expect(() => encryptField("texto")).toThrow(ServiceUnavailableException);
  });

  it("decryptField lanza ServiceUnavailableException cuando PATIENT_ENCRYPTION_KEY es undefined", () => {
    // Ciframos primero con la clave real...
    setMockKey(TEST_KEY_HEX);
    const cipher = encryptField("texto");
    // ...luego quitamos la clave y verificamos que el descifrado falle.
    setMockKey(undefined);
    expect(() => decryptField(cipher)).toThrow(ServiceUnavailableException);
  });
});
