"use client";

import { useEffect, useState } from "react";

type Stats = {
  users: number;
  projects: number;
  builds: number;
  newUsers7d: number;
};

const fmt = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);

/**
 * Public usage counter shown on the dashboard. Lightweight social-proof /
 * traction signal — aggregate numbers only, no personal data.
 */
export function StatsWidget({ className = "" }: { className?: string }) {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Stats | null) => {
        if (active && d) setStats(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!stats) return null;

  const items = [
    { icon: "group", label: "Builders", value: stats.users },
    { icon: "folder_open", label: "Projects", value: stats.projects },
    { icon: "bolt", label: "Builds", value: stats.builds },
  ];

  return (
    <div
      className={`mx-auto grid max-w-md grid-cols-3 gap-3 ${className}`}
      title={
        stats.newUsers7d > 0
          ? `${stats.newUsers7d} new builders joined this week`
          : undefined
      }
    >
      {items.map((it) => (
        <div
          key={it.label}
          className="flex flex-col items-center gap-1 rounded-xl border border-outline-variant bg-surface-container-low px-3 py-3"
        >
          <span className="material-symbols-outlined !text-[18px] text-primary">
            {it.icon}
          </span>
          <span className="text-lg font-semibold tabular-nums text-on-surface">
            {fmt(it.value)}
          </span>
          <span className="text-[11px] text-on-surface-variant">{it.label}</span>
        </div>
      ))}
    </div>
  );
}
