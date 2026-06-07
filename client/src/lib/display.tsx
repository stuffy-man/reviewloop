import { cn } from "@/lib/utils";
import type { Status, Health, Decision, Priority } from "@/lib/types";

export function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const s = Math.floor(diff / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

const statusStyles: Record<Status, { label: string; cls: string }> = {
  pulled: { label: "Pulled", cls: "bg-muted text-muted-foreground" },
  analyzing: { label: "AI analyzing…", cls: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  analyzed: { label: "Awaiting review", cls: "bg-sky-500/15 text-sky-400 border-sky-500/30" },
  closed: { label: "Closed", cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  error: { label: "Analysis failed", cls: "bg-rose-500/15 text-rose-400 border-rose-500/30" },
};

export function StatusBadge({ status }: { status: Status }) {
  const s = statusStyles[status] ?? statusStyles.pulled;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-transparent px-2.5 py-0.5 text-[11px] font-medium",
        s.cls,
      )}
      data-testid={`status-${status}`}
    >
      {status === "analyzing" && (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
      )}
      {s.label}
    </span>
  );
}

const healthStyles: Record<Health, { label: string; cls: string }> = {
  "on-track": { label: "On track", cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" },
  "needs-attention": { label: "Needs attention", cls: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  "at-risk": { label: "At risk", cls: "bg-rose-500/15 text-rose-400 border-rose-500/30" },
};

export function HealthBadge({ health }: { health: Health }) {
  const v = healthStyles[health] ?? healthStyles["needs-attention"];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        v.cls,
      )}
    >
      {v.label}
    </span>
  );
}

export function PriorityDot({ priority }: { priority: Priority }) {
  const cls =
    priority === "high"
      ? "bg-rose-400"
      : priority === "medium"
        ? "bg-amber-400"
        : "bg-sky-400";
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
      <span className={cn("h-2 w-2 rounded-full", cls)} />
      {priority}
    </span>
  );
}

const decisionStyles: Record<Decision, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "text-muted-foreground" },
  approved: { label: "Approved", cls: "text-emerald-400" },
  edited: { label: "Edited & accepted", cls: "text-sky-400" },
  rejected: { label: "Rejected", cls: "text-rose-400" },
};

export function DecisionTag({ decision }: { decision: Decision }) {
  const d = decisionStyles[decision] ?? decisionStyles.pending;
  return <span className={cn("text-[11px] font-semibold", d.cls)}>{d.label}</span>;
}

export function CategoryChip({ category }: { category: string }) {
  return (
    <span className="rounded border border-border bg-secondary/40 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {category}
    </span>
  );
}

export function ScoreRing({ score }: { score: number }) {
  const color =
    score >= 80 ? "text-emerald-400" : score >= 55 ? "text-amber-400" : "text-rose-400";
  return (
    <div className="flex items-baseline gap-1">
      <span className={cn("text-2xl font-bold tabular-nums", color)}>{score}</span>
      <span className="text-xs text-muted-foreground">/100</span>
    </div>
  );
}

// Short SHA for display.
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
