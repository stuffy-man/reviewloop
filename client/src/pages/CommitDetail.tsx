import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, useLocation, Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  StatusBadge,
  HealthBadge,
  ScoreRing,
  DecisionTag,
  PriorityDot,
  CategoryChip,
  timeAgo,
  shortSha,
} from "@/lib/display";
import type { Commit, NextStep } from "@/lib/types";
import { parseFiles } from "@/lib/types";
import {
  ArrowLeft,
  Check,
  Pencil,
  X,
  RotateCcw,
  Github,
  ExternalLink,
  RefreshCw,
  FileDiff,
} from "lucide-react";

export default function CommitDetail() {
  const [, params] = useRoute("/commits/:id");
  const [, reviewParams] = useRoute("/review/:id");
  const [loc] = useLocation();
  const id = Number(params?.id ?? reviewParams?.id);
  const reviewerMode = loc.startsWith("/review");

  const { data: commit, isLoading } = useQuery<Commit>({
    queryKey: ["/api/commits", id],
    enabled: Number.isFinite(id),
    refetchInterval: (q) => {
      const c = q.state.data as Commit | undefined;
      return c && (c.status === "analyzing" || c.status === "pulled") ? 2000 : false;
    },
  });

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!commit) return <p className="text-sm text-muted-foreground">Commit not found.</p>;

  const files = parseFiles(commit.files);
  const subject = commit.message.split("\n")[0];
  const bodyLines = commit.message.split("\n").slice(1).join("\n").trim();
  const backHref = reviewerMode ? "/review" : "/";

  return (
    <div className="space-y-6">
      <Link
        href={backHref}
        data-testid="link-back"
        className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to {reviewerMode ? "queue" : "commits"}
      </Link>

      {/* Commit header */}
      <div className="rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <code className="rounded bg-secondary/60 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                {shortSha(commit.sha)}
              </code>
              <StatusBadge status={commit.status} />
              {commit.health && <HealthBadge health={commit.health} />}
            </div>
            <h1 className="mt-2 text-lg font-semibold tracking-tight">{subject}</h1>
            <div className="mt-1 flex items-center gap-2 text-[12px] text-muted-foreground">
              <span>{commit.author}</span>
              <span>·</span>
              <span>{timeAgo(commit.createdAt)}</span>
              {commit.htmlUrl && (
                <>
                  <span>·</span>
                  <a
                    href={commit.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:text-foreground"
                    data-testid="link-github-commit"
                  >
                    <Github className="h-3.5 w-3.5" /> View on GitHub
                  </a>
                </>
              )}
            </div>
          </div>
          {typeof commit.score === "number" && <ScoreRing score={commit.score} />}
        </div>

        {bodyLines && (
          <pre className="mt-4 whitespace-pre-wrap rounded-md bg-secondary/30 p-3 text-[12px] leading-relaxed text-muted-foreground">
            {bodyLines}
          </pre>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <FileDiff className="h-3.5 w-3.5" /> {files.length} file{files.length === 1 ? "" : "s"}
          </span>
          <span className="text-emerald-400">+{commit.additions}</span>
          <span className="text-rose-400">−{commit.deletions}</span>
        </div>
        {files.length > 0 && (
          <ul className="mt-3 space-y-1">
            {files.map((f) => (
              <li key={f.name} className="flex items-center gap-2 text-[12px]">
                <span className="font-mono text-muted-foreground">{f.name}</span>
                <span className="text-emerald-400">+{f.additions}</span>
                <span className="text-rose-400">−{f.deletions}</span>
                <CategoryChip category={f.status} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* AI assessment */}
      {commit.status === "error" ? (
        <ErrorPanel commit={commit} />
      ) : commit.status === "analyzing" || commit.status === "pulled" ? (
        <div className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
          AI is analyzing this commit…
        </div>
      ) : (
        <>
          {commit.assessment && (
            <div className="rounded-lg border border-border bg-card p-5">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
                AI assessment
              </h2>
              <p className="mt-2 text-sm leading-relaxed">{commit.assessment}</p>
            </div>
          )}

          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
                Proposed next steps
              </h2>
              {!reviewerMode && (
                <Link
                  href={`/review/${commit.id}`}
                  className="text-[12px] text-primary hover:underline"
                  data-testid="link-open-as-reviewer"
                >
                  Open as reviewer →
                </Link>
              )}
            </div>
            <div className="space-y-3">
              {commit.nextSteps.map((step) => (
                <NextStepCard
                  key={step.id}
                  step={step}
                  commitId={commit.id}
                  reviewerMode={reviewerMode}
                />
              ))}
              {commit.nextSteps.length === 0 && (
                <div className="rounded-lg border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
                  The AI proposed no next steps for this commit.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ErrorPanel({ commit }: { commit: Commit }) {
  const { toast } = useToast();
  const reanalyze = useMutation({
    mutationFn: async () => apiRequest("POST", `/api/commits/${commit.id}/reanalyze`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/commits", commit.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/commits"] });
      toast({ title: "Re-analyzing", description: "The AI is taking another pass." });
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Failed", description: err.message }),
  });
  return (
    <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-5">
      <h2 className="text-sm font-semibold text-rose-400">AI analysis failed</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">{commit.errorMessage}</p>
      <Button
        variant="outline"
        size="sm"
        className="mt-3 gap-2"
        onClick={() => reanalyze.mutate()}
        disabled={reanalyze.isPending}
        data-testid="button-reanalyze"
      >
        <RefreshCw className={reanalyze.isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Retry
      </Button>
    </div>
  );
}

function NextStepCard({
  step,
  commitId,
  reviewerMode,
}: {
  step: NextStep;
  commitId: number;
  reviewerMode: boolean;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(step.decidedTitle ?? step.title);
  const [body, setBody] = useState(step.decidedBody ?? step.body);
  const [note, setNote] = useState(step.reviewerNote ?? "");

  const decide = useMutation({
    mutationFn: async (payload: {
      decision: string;
      decidedTitle?: string;
      decidedBody?: string;
      reviewerNote?: string;
    }) => {
      const res = await apiRequest("PATCH", `/api/next-steps/${step.id}`, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/commits", commitId] });
      queryClient.invalidateQueries({ queryKey: ["/api/commits"] });
      setEditing(false);
    },
    onError: (err: any) => toast({ variant: "destructive", title: "Failed", description: err.message }),
  });

  const createIssue = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/next-steps/${step.id}/create-issue`);
      return res.json();
    },
    onSuccess: (data: NextStep) => {
      queryClient.invalidateQueries({ queryKey: ["/api/commits", commitId] });
      queryClient.invalidateQueries({ queryKey: ["/api/commits"] });
      toast({ title: `Issue #${data.issueNumber} created`, description: "Filed on GitHub." });
    },
    onError: (err: any) =>
      toast({ variant: "destructive", title: "Couldn't create issue", description: err.message }),
  });

  const finalTitle = step.decidedTitle ?? step.title;
  const finalBody = step.decidedBody ?? step.body;
  const decided = step.decision !== "pending";
  const accepted = step.decision === "approved" || step.decision === "edited";

  return (
    <div
      className="rounded-lg border border-border bg-card p-4"
      data-testid={`nextstep-${step.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <CategoryChip category={step.category} />
          <PriorityDot priority={step.priority} />
        </div>
        <DecisionTag decision={step.decision} />
      </div>

      {editing ? (
        <div className="mt-3 space-y-2">
          <input
            className="input w-full"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Issue title"
            data-testid={`input-title-${step.id}`}
          />
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            placeholder="Issue body (markdown)"
            data-testid={`input-body-${step.id}`}
          />
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Reviewer note (optional)"
            data-testid={`input-note-${step.id}`}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() =>
                decide.mutate({ decision: "edited", decidedTitle: title, decidedBody: body, reviewerNote: note })
              }
              disabled={decide.isPending || !title.trim()}
              data-testid={`button-save-${step.id}`}
            >
              Save edit
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm font-medium">{finalTitle}</p>
          <pre className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-muted-foreground">
            {finalBody}
          </pre>
          {step.decision === "edited" && step.title !== finalTitle && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              AI originally: <span className="italic">{step.title}</span>
            </p>
          )}
          {step.rationale && (
            <p className="mt-2 text-[12px] text-muted-foreground">
              <span className="font-medium text-foreground/80">Why:</span> {step.rationale}
            </p>
          )}
          {step.reviewerNote && (
            <p className="mt-1 text-[12px] text-sky-400">Reviewer: {step.reviewerNote}</p>
          )}
        </>
      )}

      {/* Reviewer actions */}
      {reviewerMode && !editing && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {!accepted && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => decide.mutate({ decision: "approved" })}
              disabled={decide.isPending}
              data-testid={`button-approve-${step.id}`}
            >
              <Check className="h-3.5 w-3.5" /> Approve
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => setEditing(true)}
            data-testid={`button-edit-${step.id}`}
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
          {step.decision !== "rejected" && (
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5 text-rose-400 hover:text-rose-300"
              onClick={() => decide.mutate({ decision: "rejected" })}
              disabled={decide.isPending}
              data-testid={`button-reject-${step.id}`}
            >
              <X className="h-3.5 w-3.5" /> Reject
            </Button>
          )}
          {decided && (
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5 text-muted-foreground"
              onClick={() => decide.mutate({ decision: "pending" })}
              disabled={decide.isPending}
              data-testid={`button-reset-${step.id}`}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
          )}

          {/* Create-issue: only for accepted items */}
          <div className="ml-auto">
            {step.issueUrl ? (
              <a
                href={step.issueUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[12px] font-medium text-emerald-400 hover:bg-emerald-500/20"
                data-testid={`link-issue-${step.id}`}
              >
                <Github className="h-3.5 w-3.5" /> Issue #{step.issueNumber}
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              accepted && (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => createIssue.mutate()}
                  disabled={createIssue.isPending}
                  data-testid={`button-create-issue-${step.id}`}
                >
                  <Github className="h-3.5 w-3.5" />
                  {createIssue.isPending ? "Filing…" : "Create GitHub issue"}
                </Button>
              )
            )}
          </div>
        </div>
      )}

      {/* Non-reviewer: show issue link if created */}
      {!reviewerMode && step.issueUrl && (
        <a
          href={step.issueUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-emerald-400 hover:underline"
        >
          <Github className="h-3.5 w-3.5" /> Issue #{step.issueNumber} <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}
