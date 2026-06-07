import { Switch, Route, Router, Link, useLocation } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { GitCommitHorizontal, ClipboardCheck, Settings as SettingsIcon } from "lucide-react";
import CommitsView from "@/pages/CommitsView";
import ReviewerView from "@/pages/ReviewerView";
import CommitDetail from "@/pages/CommitDetail";
import SettingsPage from "@/pages/Settings";
import NotFound from "@/pages/not-found";

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-label="Forge Commit Loop">
        <path
          d="M4 6h16M4 6l3 6-3 6M20 6l-3 6 3 6M7 12h10"
          stroke="hsl(28 92% 54%)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex flex-col leading-none">
        <span className="text-[13px] font-semibold tracking-tight">Forge Commit Loop</span>
        <span className="text-[10px] text-muted-foreground">commit → AI analysis → next-step issues</span>
      </div>
    </div>
  );
}

function NavTab({
  href,
  active,
  icon: Icon,
  label,
  testid,
}: {
  href: string;
  active: boolean;
  icon: typeof ClipboardCheck;
  label: string;
  testid: string;
}) {
  return (
    <Link
      href={href}
      data-testid={testid}
      className={cn(
        "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
        active
          ? "bg-primary/15 text-primary"
          : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={1.9} />
      {label}
    </Link>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const [loc] = useLocation();
  const isReviewer = loc.startsWith("/review");
  const isSettings = loc.startsWith("/settings");
  const isCommits = !isReviewer && !isSettings;
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 flex items-center gap-6 border-b border-border bg-background/90 px-5 py-3 backdrop-blur">
        <Link href="/" data-testid="link-home">
          <Logo />
        </Link>
        <nav className="ml-auto flex items-center gap-1">
          <NavTab
            href="/"
            active={isCommits}
            icon={GitCommitHorizontal}
            label="Commits"
            testid="nav-commits"
          />
          <NavTab
            href="/review"
            active={isReviewer}
            icon={ClipboardCheck}
            label="Reviewer"
            testid="nav-reviewer"
          />
          <NavTab
            href="/settings"
            active={isSettings}
            icon={SettingsIcon}
            label="Settings"
            testid="nav-settings"
          />
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-8">{children}</main>
    </div>
  );
}

function AppRouter() {
  return (
    <Switch>
      <Route path="/" component={CommitsView} />
      <Route path="/review" component={ReviewerView} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/commits/:id" component={CommitDetail} />
      <Route path="/review/:id" component={CommitDetail} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router hook={useHashLocation}>
          <Shell>
            <AppRouter />
          </Shell>
        </Router>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
