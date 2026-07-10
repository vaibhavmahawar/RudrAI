import { randomBytes } from "node:crypto";

/**
 * Derives a URL-safe org slug from a name, with a short random suffix to keep it unique
 * without a read-then-write race. The `slug @unique` constraint is the real guard.
 */
export function slugify(name: string): string {
  const suffix = randomBytes(3).toString("hex");
  return `${baseSlugify(name) || "org"}-${suffix}`;
}

/**
 * URL-safe slug with no random suffix, for resources that dedupe deterministically per scope
 * (e.g. projects, `-2`/`-3` on collision — see projects.service). Empty input → "".
 */
export function baseSlugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
