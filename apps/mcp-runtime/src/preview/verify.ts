/**
 * Runtime verification for a running preview. Booting a dev server only proves the process started —
 * not that the app actually works in a browser (a SPA can serve a blank page then throw
 * "Failed to fetch" once its JS runs). This loads the preview URL in a headless Chrome and collects
 * real browser signals — uncaught errors, console errors, failed requests, a Vite error overlay, or
 * a blank render — so the caller can hand them to the Fixer.
 *
 * Best-effort by design: we use puppeteer-core with the SYSTEM Chrome (no Chromium download). If no
 * browser is found or it can't launch, we report `verified: false` and the caller treats it as
 * "couldn't check" (never a failure), so environments without Chrome are unaffected.
 */

import { existsSync } from "node:fs";
import type { Browser, ConsoleMessage, HTTPRequest, HTTPResponse } from "puppeteer-core";

export interface RuntimeVerifyResult {
  /** No blocking runtime errors were observed. Always true when `verified` is false. */
  ok: boolean;
  /** Human-readable browser errors to hand to the Fixer (deduped + capped). */
  errors: string[];
  /** True only if a browser actually loaded the page; false ⇒ "couldn't check", not a pass/fail. */
  verified: boolean;
}

const MAX_ERRORS = 12;
const ERROR_CHARS = 300;
/** How long to let late fetches/renders settle after networkidle before snapshotting errors. */
const SETTLE_MS = 2_000;
const NAV_TIMEOUT_MS = 25_000;

/** Candidate system-Chrome locations, most specific first. `PUPPETEER_EXECUTABLE_PATH` wins. */
function resolveChrome(): string | null {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ];
  for (const path of candidates) {
    if (path && existsSync(path)) return path;
  }
  return null;
}

/** Noise we never want to treat as a real app error (harmless in dev previews). */
function isNoise(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("favicon.ico") ||
    t.endsWith(".map") ||
    t.includes("sourcemap") ||
    t.includes("react devtools") ||
    t.includes("download the react devtools") ||
    // The browser auto-logs this generic line for EVERY failed subresource (incl. favicon). It has
    // no URL, so we can't tell if it matters — the request-level events below carry the URL and are
    // filtered properly, making this line pure duplicate noise.
    t.includes("failed to load resource")
  );
}

export async function verifyPreviewUrl(url: string): Promise<RuntimeVerifyResult> {
  if (!url) return { ok: true, errors: [], verified: false };
  const executablePath = resolveChrome();
  if (!executablePath) return { ok: true, errors: [], verified: false };

  const errors: string[] = [];
  const add = (msg: string): void => {
    if (!msg || isNoise(msg)) return;
    const trimmed = msg.length > ERROR_CHARS ? `${msg.slice(0, ERROR_CHARS)}…` : msg;
    if (!errors.includes(trimmed)) errors.push(trimmed);
  };

  let browser: Browser | undefined;
  try {
    const puppeteer = await import("puppeteer-core");
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    });
    const page = await browser.newPage();

    page.on("pageerror", (err) => add(`Uncaught error: ${(err as Error).message}`));
    page.on("console", (msg) => {
      const m = msg as ConsoleMessage;
      if (m.type() === "error") add(`console.error: ${m.text()}`);
    });
    page.on("requestfailed", (req) => {
      const r = req as HTTPRequest;
      add(`Request failed: ${r.method()} ${r.url()} (${r.failure()?.errorText ?? "failed"})`);
    });
    page.on("response", (res) => {
      const r = res as HTTPResponse;
      const status = r.status();
      // 5xx anywhere is a real failure; 4xx only matters for the app's own data calls (fetch/xhr) —
      // a 404 on a favicon/image/static asset is harmless dev noise.
      const type = r.request().resourceType();
      if (status >= 500) add(`HTTP ${status} from ${r.url()}`);
      else if (status >= 400 && (type === "fetch" || type === "xhr")) {
        add(`HTTP ${status} from ${r.url()}`);
      }
    });

    try {
      await page.goto(url, { waitUntil: "networkidle2", timeout: NAV_TIMEOUT_MS });
    } catch (err) {
      add(`Page failed to load: ${err instanceof Error ? err.message : String(err)}`);
    }
    await new Promise((r) => setTimeout(r, SETTLE_MS));

    // Vite surfaces build/import errors as a full-screen custom-element overlay.
    const hasOverlay = await page
      .$("vite-error-overlay")
      .then((el) => Boolean(el))
      .catch(() => false);
    if (hasOverlay) add("Vite error overlay is shown (build/import error).");

    // A SPA that renders nothing (no text and no visual elements) is a broken build. `document` is a
    // browser global evaluated inside Chrome; reach it via globalThis so this Node tsconfig (no DOM
    // lib) still typechecks.
    const rendered = await page
      .evaluate(() => {
        const doc = (
          globalThis as unknown as {
            document?: {
              body?: { innerText?: string };
              querySelectorAll(sel: string): { length: number };
            };
          }
        ).document;
        const text = (doc?.body?.innerText ?? "").trim();
        const visuals = doc?.querySelectorAll("canvas, svg, img, input, button, video").length ?? 0;
        return { textLen: text.length, visuals };
      })
      .catch(() => ({ textLen: 1, visuals: 1 }));
    if (rendered.textLen === 0 && rendered.visuals === 0) {
      add("Blank page: the app rendered no visible content.");
    }

    const capped = errors.slice(0, MAX_ERRORS);
    return { ok: capped.length === 0, errors: capped, verified: true };
  } catch {
    // Launch/protocol failure ⇒ we couldn't verify; never a run failure.
    return { ok: true, errors: [], verified: false };
  } finally {
    await browser?.close().catch(() => undefined);
  }
}
