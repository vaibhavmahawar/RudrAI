import { describe, expect, it } from "vitest";
import { SecretBox, last4 } from "./secret-box.js";

describe("SecretBox", () => {
  it("round-trips plaintext through encrypt/decrypt", () => {
    const box = new SecretBox("a-sufficiently-long-secret-key");
    const secret = "ghp_supersecrettoken1234";
    const blob = box.encrypt(secret);
    expect(blob).not.toContain(secret);
    expect(box.decrypt(blob)).toBe(secret);
  });

  it("produces different ciphertext each time (random IV)", () => {
    const box = new SecretBox("a-sufficiently-long-secret-key");
    expect(box.encrypt("same")).not.toBe(box.encrypt("same"));
  });

  it("fails to decrypt with the wrong key", () => {
    const blob = new SecretBox("key-number-one-abcdef").encrypt("secret");
    expect(() => new SecretBox("a-different-key-zyxwvu").decrypt(blob)).toThrow();
  });

  it("fails to decrypt a tampered blob", () => {
    const box = new SecretBox("a-sufficiently-long-secret-key");
    const blob = box.encrypt("secret");
    const bytes = Buffer.from(blob, "base64");
    const idx = bytes.length - 1;
    bytes[idx] = (bytes.at(-1) ?? 0) ^ 0x01;
    expect(() => box.decrypt(bytes.toString("base64"))).toThrow();
  });

  it("last4 returns the trailing characters", () => {
    expect(last4("ghp_abcd1234")).toBe("1234");
    expect(last4("ab")).toBe("ab");
  });
});
