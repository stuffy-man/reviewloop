import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { RefreshCw, GitCommitHorizontal, ArrowRight, FileDiff } from "lucide-react";
import { StatusBadge, ScoreRing, timeAgo, shortSha } from "@/lib/display";
import type { Commit } from "@/lib/types";
import { parseFiles } from "@/lib/types";

interface Config {
  repo: string;
  branch: string;
}

export default function CommitsView() {
  const { toast } = useToast();

  const { data: config } = useQuery<Config>({ queryKey: ["/api/config"] });

  const { data: commits = [], isLoading } = useQuery<Commit[]>({
    queryKey: ["/api/commits"],
    refetchInterval: (q) => {
      const list = (q.state.data as Commit[]) || [];
      return list.some((c) => c.status === "analyzing" || c.status === "pulled") ? 2000 : false;
    },
  });

  const pull = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/commits/pull-latest");
      return res.json();
    },
    onSuccess: (data: { isNew: boolean; commit: Commit }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/commits"] });
      toast({
        title: data.isNew ? "Latest commit pulled" : "Already up to date",
        description: data.isNew
          ? `${shortSha(data.commit.sha)} — AI is analyzing it now.`
          : `${shortSha(data.commit.sha)} is the newest commit and is already in the loop.`,
      });
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Couldn't pull commit", description: err.message });
    },
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Commits</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Pull the latest commit from{" "}
            <span className="font-medium text-foreground">
              {config ? `${config.repo}@${config.branch}` : "your repo"}
            </span>
            . The AI analyzes what shipped and proposes next steps for a human to approve, edit, or
            reject — and turn into GitHub issues.
          </p>
        </div>
        <Button
          onClick={() => pull.mutate()}
          disabled={pull.isPending}
          data-testid="button-pull-latest"
          className="gap-2"
        >
          <RefreshCw className={pull.isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          {pull.isPending ? "Pulling…" : "Pull latest commit"}
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-border bg-card" />
          ))}
        </div>
      ) : commits.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-16 text-center">
          <GitCommitHorizontal className="h-7 w-7 text-muted-foreground" strokeWidth={1.6} />
          <div>
            <p className="text-sm font-medium">No commits in the loop yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Hit “Pull latest commit” to bring in the newest commit and run AI analysis.
            </p>
          </div>
        </div>
      ) : (
        <ul className="space-y-3" data-testid="list-commits">
          {commits.map((c) => (
            <CommitCard key={c.id} commit={c} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CommitCard({ commit }: { commit: Commit }) {
  const files = parseFiles(commit.files);
  const subject = commit.message.split("\n")[0];
  const pending = commit.nextSteps.filter((s) => s.decision === "pending").length;
  return (
    <li>
      <Link
        href={`/commits/${commit.id}`}
        data-testid={`card-commit-${commit.id}`}
        className="group block rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <code className="rounded bg-secondary/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {shortSha(commit.sha)}
              </code>
              <StatusBadge status={commit.status} />
            </div>
            <p className="mt-2 truncate text-sm font-medium" data-testid={`text-commit-subject-${commit.id}`}>
              {subject}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <FileDiff className="h-3.5 w-3.5" />
                {files.length} file{files.length === 1 ? "" : "s"}
              </span>
              <span className="text-emerald-400">+{commit.additions}</span>
              <span className="text-rose-400">−{commit.deletions}</span>
              <span>{commit.author}</span>
              <span>{timeAgo(commit.createdAt)}</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            {typeof commit.score === "number" && <ScoreRing score={commit.score} />}
            {commit.status === "analyzed" && pending > 0 && (
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                {pending} to review
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground transition-colors group-hover:text-foreground">
              Open <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}
