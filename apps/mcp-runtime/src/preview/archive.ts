import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { projectRoot, workspaceKey } from "../tools/filesystem/sandbox.js";

/**
 * Dependency-free project export (P3). Two consumers share the same file-collection pass:
 *  - `archiveWorkspace` → a downloadable `.zip` of a run's generated code ("run it locally").
 *  - GitHub publish → the same files pushed to a fresh repo.
 *
 * We implement a minimal ZIP writer (store/deflate) with Node built-ins rather than adding an
 * archiver dependency: the runtime ships no zip lib, and a hand-rolled writer works identically in
 * a bare `node:20` container. Generated artefacts (deps, VCS, build output) are excluded so the
 * export is the source a human actually edits.
 */

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  "dist",
  "build",
  ".next",
  ".cache",
  ".turbo",
]);

/** Hard caps so a runaway workspace can't exhaust memory building an in-process archive. */
const MAX_FILES = 5000;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024; // 64 MiB of source

export interface WorkspaceFile {
  /** Forward-slash path relative to the workspace root (zip/GitHub both want POSIX separators). */
  path: string;
  data: Buffer;
}

/** Walk a run's workspace, skipping generated dirs, returning the source files (bounded). */
export function collectWorkspaceFiles(root: string): WorkspaceFile[] {
  const out: WorkspaceFile[] = [];
  let totalBytes = 0;

  const walk = (dir: string, rel: string): void => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (out.length >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) return;
      const abs = path.join(dir, name);
      const relPath = rel ? `${rel}/${name}` : name;
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (IGNORED_DIRS.has(name)) continue;
        walk(abs, relPath);
      } else if (st.isFile()) {
        if (totalBytes + st.size > MAX_TOTAL_BYTES) continue;
        out.push({ path: relPath, data: readFileSync(abs) });
        totalBytes += st.size;
      }
    }
  };

  walk(root, "");
  return out;
}

/** Collect a run's workspace files by (projectId, runId); `null` if the workspace has no files. */
export function collectRunFiles(
  workspaceRoot: string,
  projectId: string,
  runId: string,
): WorkspaceFile[] | null {
  const root = projectRoot(workspaceRoot, workspaceKey(projectId, runId));
  const files = collectWorkspaceFiles(root);
  return files.length > 0 ? files : null;
}

// ── Minimal ZIP writer ───────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xff_ff_ff_ff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0;
}

/** Build a ZIP archive (deflate) of the given files entirely in memory. */
export function zipFiles(files: WorkspaceFile[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = Buffer.from(file.path, "utf8");
    const crc = crc32(file.data);
    const compressed = deflateRawSync(file.data);
    const useStore = compressed.length >= file.data.length;
    const method = useStore ? 0 : 8;
    const body = useStore ? file.data : compressed;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18); // compressed size
    local.writeUInt32LE(file.data.length, 22); // uncompressed size
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    localChunks.push(local, nameBytes, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02_01_4b_50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8); // flags
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12); // mod time
    central.writeUInt16LE(0, 14); // mod date
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra length
    central.writeUInt16LE(0, 32); // comment length
    central.writeUInt16LE(0, 34); // disk number start
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42); // local header offset
    centralChunks.push(central, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt16LE(0, 4); // disk number
  end.writeUInt16LE(0, 6); // disk with central dir
  end.writeUInt16LE(files.length, 8); // entries this disk
  end.writeUInt16LE(files.length, 10); // total entries
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localChunks, centralDir, end]);
}

/** Zip a run's workspace; `null` when it contains no files. */
export function archiveWorkspace(
  workspaceRoot: string,
  projectId: string,
  runId: string,
): Buffer | null {
  const files = collectRunFiles(workspaceRoot, projectId, runId);
  return files ? zipFiles(files) : null;
}
