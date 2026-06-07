import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { resolve } from "node:path";

// ── At-rest secret encryption ────────────────────────────────────────────────
// AES-256-GCM, 12-byte IV, 16-byte auth tag. The key (32 bytes) is read from
// SECRETS_KEY (hex) if set; otherwise generated once and persisted to
// `.secrets-key` (0o600) in the project root. The file is gitignored.
//
// Ciphertext layout (base64): iv (12) || tag (16) || ciphertext.

const KEY_FILE = resolve(process.cwd(), ".secrets-key");

function loadOrCreateKey(): Buffer {
  const fromEnv = process.env.SECRETS_KEY;
  if (fromEnv && fromEnv.trim()) {
    const buf = Buffer.from(fromEnv.trim(), "hex");
    if (buf.length !== 32) {
      throw new Error(
        `SECRETS_KEY must be 32 bytes hex (64 chars), got ${buf.length} bytes`,
      );
    }
    return buf;
  }
  if (existsSync(KEY_FILE)) {
    const hex = readFileSync(KEY_FILE, "utf8").trim();
    const buf = Buffer.from(hex, "hex");
    if (buf.length === 32) return buf;
    // Fall through and regenerate if the file is malformed.
    console.warn(`[crypto] ${KEY_FILE} is malformed, regenerating.`);
  }
  const fresh = randomBytes(32);
  writeFileSync(KEY_FILE, fresh.toString("hex"), { mode: 0o600 });
  try {
    chmodSync(KEY_FILE, 0o600);
  } catch {
    /* best-effort on platforms without chmod */
  }
  console.log(`[crypto] Generated new at-rest secrets key at ${KEY_FILE}`);
  return fresh;
}

const KEY = loadOrCreateKey();

// Marker prefix on stored ciphertexts so we can distinguish encrypted blobs
// from any legacy/plaintext values that might appear in the JSON column.
const PREFIX = "enc::v1::";

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, tag, ct]).toString("base64");
  return PREFIX + packed;
}

export function decryptSecret(stored: string): string {
  if (!stored) return "";
  if (!stored.startsWith(PREFIX)) {
    // Backward-compat: treat unprefixed values as plaintext.
    return stored;
  }
  const packed = Buffer.from(stored.slice(PREFIX.length), "base64");
  if (packed.length < 28) {
    throw new Error("Encrypted secret is too short to be valid.");
  }
  const iv = packed.subarray(0, 12);
  const tag = packed.subarray(12, 28);
  const ct = packed.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(ct), decipher.final()]);
  return out.toString("utf8");
}

// Render a masked preview for the UI: keeps a short prefix and last 3 chars.
export function maskSecret(plain: string): string {
  if (!plain) return "";
  const trimmed = plain.trim();
  if (trimmed.length <= 6) return "•".repeat(trimmed.length);
  const head = trimmed.slice(0, 3);
  const tail = trimmed.slice(-3);
  return `${head}…${tail}`;
}
