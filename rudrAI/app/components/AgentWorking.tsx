/**
 * Animated "agent is working" indicator. Uses the neon stag emblem
 * (public/brand/agent.jpg) with a pulsing glow and a rotating conic ring,
 * shown while RudrAI is planning, thinking, or writing code.
 */
export function AgentWorking({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-outline-variant/30 bg-surface-container-low p-3">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center">
        <span
          className="agent-ring absolute inset-0 rounded-full opacity-70"
          style={{
            background:
              "conic-gradient(from 0deg, transparent 0deg, var(--primary) 120deg, var(--secondary) 240deg, transparent 360deg)",
            maskImage: "radial-gradient(closest-side, transparent 68%, #000 70%)",
            WebkitMaskImage:
              "radial-gradient(closest-side, transparent 68%, #000 70%)",
          }}
        />
        <span
          className="agent-emblem relative h-7 w-7 rounded-full bg-cover ring-1 ring-black/40"
          style={{
            backgroundImage: "url('/brand/agent.jpg')",
            backgroundSize: "150%",
            backgroundPosition: "center 22%",
          }}
        />
      </span>
      <span className="ai-shimmer text-label-sm text-on-surface-variant">
        {label}
      </span>
    </div>
  );
}
