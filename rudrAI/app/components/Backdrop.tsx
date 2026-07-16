/**
 * Brand artwork backdrop from the Stitch design system (vendored under
 * public/backdrops). Each surface passes the correct image + blend so the look
 * matches the original designs:
 *   - Login  -> auth.jpg  (opacity-60 mix-blend-luminosity => grey node network)
 *   - Landing-> grid.jpg  (faint opacity-[0.12] mix-blend-screen circuitry)
 */
export function Backdrop({
  src,
  className = "",
  imgClassName = "",
  overlayClassName = "",
}: {
  src: string;
  className?: string;
  imgClassName?: string;
  overlayClassName?: string;
}) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
    >
      <div
        className={`absolute inset-0 ${imgClassName || "bg-cover bg-center"}`}
        style={{ backgroundImage: `url('${src}')` }}
      />
      {overlayClassName && (
        <div className={`absolute inset-0 ${overlayClassName}`} />
      )}
    </div>
  );
}
