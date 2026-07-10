import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { archiveWorkspace, collectWorkspaceFiles, zipFiles } from "./archive.js";

function tempRoot(): string {
  return mkdtempSync(path.join(tmpdir(), "rudra-arc-"));
}

describe("collectWorkspaceFiles", () => {
  it("collects source files but skips generated dirs (node_modules, .git, dist)", () => {
    const root = tempRoot();
    mkdirSync(path.join(root, "src"), { recursive: true });
    mkdirSync(path.join(root, "node_modules", "left-pad"), { recursive: true });
    mkdirSync(path.join(root, ".git"), { recursive: true });
    writeFileSync(path.join(root, "package.json"), "{}");
    writeFileSync(path.join(root, "src", "app.js"), "console.log(1);");
    writeFileSync(path.join(root, "node_modules", "left-pad", "index.js"), "//dep");
    writeFileSync(path.join(root, ".git", "config"), "[core]");

    const files = collectWorkspaceFiles(root).map((f) => f.path).sort();
    expect(files).toEqual(["package.json", "src/app.js"]);
  });
});

describe("zip writer", () => {
  it("produces a valid zip whose deflated entries round-trip back to the original bytes", () => {
    const original = "hello rudra ".repeat(50);
    const zip = zipFiles([{ path: "readme.txt", data: Buffer.from(original) }]);

    // Local file header signature.
    expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    // Filename is stored in the header, uncompressed.
    expect(zip.toString("latin1")).toContain("readme.txt");

    // Parse the single local entry and inflate its body to confirm correctness.
    const method = zip.readUInt16LE(8);
    const compSize = zip.readUInt32LE(18);
    const nameLen = zip.readUInt16LE(26);
    const extraLen = zip.readUInt16LE(28);
    const bodyStart = 30 + nameLen + extraLen;
    const body = zip.subarray(bodyStart, bodyStart + compSize);
    const restored = method === 8 ? inflateRawSync(body).toString() : body.toString();
    expect(restored).toBe(original);
  });

  it("archives a run workspace and returns null when it has no files", () => {
    const root = tempRoot();
    const ws = path.join(root, "proj", "run1");
    mkdirSync(ws, { recursive: true });
    writeFileSync(path.join(ws, "index.html"), "<h1>hi</h1>");

    const zip = archiveWorkspace(root, "proj", "run1");
    expect(zip).not.toBeNull();
    expect(zip!.toString("latin1")).toContain("index.html");

    expect(archiveWorkspace(root, "proj", "empty")).toBeNull();
  });
});
