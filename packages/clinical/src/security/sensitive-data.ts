import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const ENCODING_PREFIX = "aes256gcm:v1";
const IV_LENGTH = 12;
const KEY_LENGTH = 32;

export function parseAes256Key(secret: string): Buffer {
  if (!secret.trim()) {
    throw new Error("Missing AES-256 key.");
  }

  const candidates = [
    Buffer.from(secret, "base64"),
    /^[a-f0-9]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : undefined,
    Buffer.from(secret, "utf8"),
  ].filter((candidate): candidate is Buffer => Boolean(candidate));

  const key = candidates.find((candidate) => candidate.length === KEY_LENGTH);
  if (!key) {
    throw new Error("AES-256 key must decode to exactly 32 bytes.");
  }

  return key;
}

export function encryptSensitiveData(plainText: string, secret: string): string {
  const key = parseAes256Key(secret);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const cipherText = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    ENCODING_PREFIX,
    iv.toString("base64"),
    authTag.toString("base64"),
    cipherText.toString("base64"),
  ].join(":");
}

export function decryptSensitiveData(payload: string, secret: string): string {
  const [prefix, version, iv, authTag, cipherText] = payload.split(":");
  if (`${prefix}:${version}` !== ENCODING_PREFIX || !iv || !authTag || !cipherText) {
    throw new Error("Invalid encrypted payload format.");
  }

  const key = parseAes256Key(secret);
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(authTag, "base64"));

  return Buffer.concat([
    decipher.update(Buffer.from(cipherText, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
