/**
 * RudrAI logo mark (public/brand/logo.jpg). The source art is a square with
 * the wordmark baked in at the bottom, so we zoom/position to show just the
 * stag emblem inside a rounded tile. Pass sizing via `className`.
 */
export function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <div
      aria-label="RudrAI"
      role="img"
      className={`shrink-0 rounded-lg bg-cover ring-1 ring-outline-variant/40 ${className}`}
      style={{
        backgroundImage: "url('/brand/logo.jpg')",
        backgroundSize: "150%",
        backgroundPosition: "center 22%",
      }}
    />
  );
}
