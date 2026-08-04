import assert from "node:assert/strict";
import test from "node:test";

import {
  decryptSensitiveData,
  encryptSensitiveData,
  parseAes256Key,
} from "../src/security/sensitive-data.ts";

const key = Buffer.from("edubba-clone-demo-key-32-bytes!!").toString("base64");

test("aes-256-gcm encrypts and decrypts sensitive data", () => {
  const encrypted = encryptSensitiveData("sensitive patient note", key);
  const decrypted = decryptSensitiveData(encrypted, key);

  assert.notEqual(encrypted, "sensitive patient note");
  assert.equal(decrypted, "sensitive patient note");
  assert.match(encrypted, /^aes256gcm:v1:/);
});

test("aes-256 key validation rejects short secrets", () => {
  assert.throws(() => parseAes256Key("short-key"), /32 bytes/);
});
