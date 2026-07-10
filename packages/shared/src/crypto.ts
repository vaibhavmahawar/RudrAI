import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// AES-256-GCM authenticated encryption for secrets at rest (Milestone 4 §7). The stored blob is
// base64(iv[12] | tag[16] | ciphertext). Tampering or a wrong key fails the auth tag → throws,
// so we never return garbage plaintext. Promoted to @rudra/shared in Milestone 11 so mcp-runtime
// can decrypt integration tokens without a cross-app import (Level 4).
const IV_BYTES = 12;
const TAG_BYTES = 16;

function deriveKey(secret: string): Buffer {
  // SHA-256 yields a fixed 32-byte key regardless of the secret's length/format.
  return createHash("sha256").update(secret).digest();
}

export class SecretBox {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = deriveKey(secret);
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, ciphertext]).toString("base64");
  }

  decrypt(blob: string): string {
    const buf = Buffer.from(blob, "base64");
    if (buf.length < IV_BYTES + TAG_BYTES) {
      throw new Error("secret-box: malformed ciphertext");
    }
    const iv = buf.subarray(0, IV_BYTES);
    const tag = buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = buf.subarray(IV_BYTES + TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  }
}

/** Non-sensitive preview for UIs: the last 4 chars of a secret (or fewer if very short). */
export function last4(secret: string): string {
  return secret.slice(-4);
}
