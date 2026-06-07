import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import type { Commit } from "@/lib/types";
import { StatusBadge, HealthBadge, ScoreRing, timeAgo, shortSha } from "@/lib/display";
import { ClipboardCheck, ArrowRight, CheckCircle2 } from "lucide-react";

function pendingCount(c: Commit): number {
  return c.nextSteps.filter((x) => x.decision === "pending").length;
}

export default function ReviewerView() {
  const { data: commits = [], isLoading } = useQuery<Commit[]>({
    queryKey: ["/api/commits"],
    refetchInterval: (q) => {
      const list = (q.state.data as Commit[]) || [];
      return list.some((c) => c.status === "analyzing" || c.status === "pulled") ? 2500 : false;
    },
  });

  const awaiting = commits.filter((c) => c.status === "analyzed");
  const inProgress = commits.filter((c) => c.status === "analyzing" || c.status === "pulled");
  const done = commits.filter((c) => c.status === "closed");

  return (
    <div>
      <div className="flex items-center gap-3">
        <ClipboardCheck className="h-5 w-5 text-primary" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Review queue</h1>
          <p className="text-sm text-muted-foreground">
            Read each AI analysis and decide on its proposed next steps — approve, edit, or reject,
            then file them as GitHub issues.
          </p>
        </div>
      </div>

      {isLoading && <p className="mt-8 text-sm text-muted-foreground">Loading…</p>}

      <Group title="Awaiting your decision" count={awaiting.length} accent>
        {awaiting.map((c) => (
          <QueueCard key={c.id} c={c} />
        ))}
        {awaiting.length === 0 && !isLoading && (
          <EmptyRow text="Nothing waiting. Pulled commits show up here once the AI finishes analyzing." />
        )}
      </Group>

      {inProgress.length > 0 && (
        <Group title="AI analyzing" count={inProgress.length}>
          {inProgress.map((c) => (
            <QueueCard key={c.id} c={c} />
          ))}
        </Group>
      )}

      {done.length > 0 && (
        <Group title="Closed" count={done.length}>
          {done.map((c) => (
            <QueueCard key={c.id} c={c} />
          ))}
        </Group>
      )}
    </div>
  );
}

function Group({
  title,
  count,
  accent,
  children,
}: {
  title: string;
  count: number;
  accent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h2>
        <span
          className={
            "rounded-full px-2 py-0.5 text-[11px] font-semibold " +
            (accent ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground")
          }
        >
          {count}
        </span>
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function QueueCard({ c }: { c: Commit }) {
  const pend = pendingCount(c);
  const interactive = c.status === "analyzed" || c.status === "closed";
  const href = `/review/${c.id}`;
  const subject = c.message.split("\n")[0];
  const inner = (
    <div className="flex items-center gap-4 rounded-lg border border-card-border bg-card p-4">
      {c.score != null && <ScoreRing score={c.score} />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <code className="rounded bg-secondary/60 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {shortSha(c.sha)}
          </code>
          <span className="truncate text-sm font-medium">{subject}</span>
          {c.health && <HealthBadge health={c.health} />}
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>{c.author}</span>
          <span>·</span>
          <span>{timeAgo(c.createdAt)}</span>
          {c.nextSteps.length > 0 && (
            <>
              <span>·</span>
              <span>{c.nextSteps.length} next steps</span>
            </>
          )}
        </div>
      </div>
      {c.status === "closed" ? (
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-emerald-400">
          <CheckCircle2 className="h-4 w-4" /> Done
        </span>
      ) : pend > 0 ? (
        <span className="rounded-full bg-primary/15 px-2.5 py-1 text-[11px] font-semibold text-primary">
          {pend} to decide
        </span>
      ) : (
        <StatusBadge status={c.status} />
      )}
      {interactive && <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </div>
  );

  if (!interactive) return <div data-testid={`queue-${c.id}`}>{inner}</div>;
  return (
    <Link href={href} data-testid={`queue-${c.id}`} className="block transition-colors hover:[&>div]:border-primary/40">
      {inner}
    </Link>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}
