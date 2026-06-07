import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2,
  CheckCircle2,
  XCircle,
  Eye,
  EyeOff,
  RotateCcw,
} from "lucide-react";
import {
  SECRET_UNCHANGED,
  type SettingsMasked,
  type LlmProvider,
  DEFAULT_SYSTEM_PROMPT,
} from "@shared/schema";

// ── Settings page ────────────────────────────────────────────────────────────
// LLM provider, API key, model, GitHub target, system prompt, and auto-pull
// cron — all configurable from the UI. Secrets are masked on read; the user
// types a new value to replace them, or leaves the field untouched.

const PROVIDER_LABEL: Record<LlmProvider, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI",
  perplexity: "Perplexity Sonar",
  custom_openai: "Custom (OpenAI-compatible)",
};

// Suggested models per provider. Free-text override always available via the
// "Custom…" entry; we don't gate the user to this list.
const MODEL_PRESETS: Record<LlmProvider, string[]> = {
  anthropic: [
    "claude-sonnet-4-5",
    "claude-opus-4-1",
    "claude-haiku-4-5",
    "claude-3-5-sonnet-latest",
  ],
  openai: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini", "o4-mini"],
  perplexity: ["sonar", "sonar-pro", "sonar-reasoning", "sonar-reasoning-pro"],
  custom_openai: [],
};

const CUSTOM_MODEL = "__custom__";

type FormState = {
  llmProvider: LlmProvider;
  llmApiKey: string; // may be SECRET_UNCHANGED
  llmBaseUrl: string;
  llmModel: string;
  forgeRepo: string;
  forgeBranch: string;
  githubToken: string; // may be SECRET_UNCHANGED
  systemPrompt: string;
  autoPullEnabled: boolean;
  autoPullCron: string;
};

function settingsToForm(s: SettingsMasked): FormState {
  return {
    llmProvider: s.llmProvider,
    // The secret field shows the mask placeholder; typing replaces it.
    llmApiKey: s.llmApiKeySet ? SECRET_UNCHANGED : "",
    llmBaseUrl: s.llmBaseUrl,
    llmModel: s.llmModel,
    forgeRepo: s.forgeRepo,
    forgeBranch: s.forgeBranch,
    githubToken: s.githubTokenSet ? SECRET_UNCHANGED : "",
    systemPrompt: s.systemPrompt,
    autoPullEnabled: s.autoPullEnabled,
    autoPullCron: s.autoPullCron,
  };
}

export default function SettingsPage() {
  const { toast } = useToast();
  const { data: serverSettings, isLoading } = useQuery<SettingsMasked>({
    queryKey: ["/api/settings"],
  });

  const [form, setForm] = useState<FormState | null>(null);
  const [revealApiKey, setRevealApiKey] = useState(false);
  const [revealGhToken, setRevealGhToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [lastTest, setLastTest] = useState<
    { ok: boolean; message: string; latencyMs: number } | null
  >(null);
  const [testingGh, setTestingGh] = useState(false);
  const [lastGh, setLastGh] = useState<{ ok: boolean; message: string } | null>(null);

  // Initialize form once settings load.
  useEffect(() => {
    if (serverSettings && !form) setForm(settingsToForm(serverSettings));
  }, [serverSettings, form]);

  const modelIsPreset = useMemo(() => {
    if (!form) return true;
    const presets = MODEL_PRESETS[form.llmProvider];
    return presets.includes(form.llmModel);
  }, [form]);

  const saveMutation = useMutation({
    mutationFn: async (payload: Partial<FormState>) => {
      const res = await apiRequest("PUT", "/api/settings", payload);
      return (await res.json()) as SettingsMasked;
    },
    onSuccess: (next) => {
      queryClient.setQueryData(["/api/settings"], next);
      queryClient.invalidateQueries({ queryKey: ["/api/config"] });
      setForm(settingsToForm(next));
      toast({ title: "Settings saved", description: "Changes are live." });
    },
    onError: (err: any) => {
      toast({
        title: "Save failed",
        description: err?.message || String(err),
        variant: "destructive",
      });
    },
  });

  if (isLoading || !form) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading settings…
      </div>
    );
  }

  function update<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [k]: v } : prev));
  }

  function changeProvider(p: LlmProvider) {
    setForm((prev) => {
      if (!prev) return prev;
      const presets = MODEL_PRESETS[p];
      const nextModel = presets[0] || prev.llmModel;
      return { ...prev, llmProvider: p, llmModel: nextModel };
    });
  }

  async function testConnection() {
    if (!form) return;
    setTesting(true);
    setLastTest(null);
    try {
      const res = await apiRequest("POST", "/api/settings/test-connection", {
        llmProvider: form.llmProvider,
        llmApiKey: form.llmApiKey, // may be SECRET_UNCHANGED
        llmBaseUrl: form.llmBaseUrl,
        llmModel: form.llmModel,
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        latencyMs: number;
      };
      setLastTest(data);
      toast({
        title: data.ok ? "Connection OK" : "Connection failed",
        description: `${data.message} (${data.latencyMs}ms)`,
        variant: data.ok ? "default" : "destructive",
      });
    } catch (err: any) {
      const message = err?.message || String(err);
      setLastTest({ ok: false, message, latencyMs: 0 });
      toast({ title: "Connection failed", description: message, variant: "destructive" });
    } finally {
      setTesting(false);
    }
  }

  async function testGithub() {
    if (!form) return;
    setTestingGh(true);
    setLastGh(null);
    try {
      // Save first so the candidate repo/token are what gh actually uses.
      await saveMutation.mutateAsync(form);
      const res = await apiRequest("POST", "/api/settings/test-github", {});
      const data = (await res.json()) as { ok: boolean; message: string };
      setLastGh(data);
      toast({
        title: data.ok ? "Repo reachable" : "Repo check failed",
        description: data.message,
        variant: data.ok ? "default" : "destructive",
      });
    } catch (err: any) {
      const message = err?.message || String(err);
      setLastGh({ ok: false, message });
      toast({ title: "Repo check failed", description: message, variant: "destructive" });
    } finally {
      setTestingGh(false);
    }
  }

  function onSave() {
    if (!form) return;
    saveMutation.mutate(form);
  }

  function resetSystemPrompt() {
    update("systemPrompt", DEFAULT_SYSTEM_PROMPT);
  }

  const apiKeyPlaceholder = serverSettings?.llmApiKeySet
    ? `Stored: ${serverSettings.llmApiKeyMasked}`
    : "Paste your API key";
  const ghTokenPlaceholder = serverSettings?.githubTokenSet
    ? `Stored: ${serverSettings.githubTokenMasked}`
    : "Optional — leave blank to use ambient gh auth";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configure the LLM provider, GitHub target, reviewer prompt, and auto-pull schedule.
          Secrets are encrypted at rest.
        </p>
      </div>

      {/* ── LLM ─────────────────────────────────────────────────────────── */}
      <Card data-testid="card-llm">
        <CardHeader>
          <CardTitle className="text-base">LLM provider</CardTitle>
          <CardDescription>
            Anthropic uses the Messages API. Every other provider speaks the OpenAI
            chat-completions schema (works for OpenAI, Perplexity, Groq, Together, local
            Ollama, etc.).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="provider">Provider</Label>
              <Select
                value={form.llmProvider}
                onValueChange={(v) => changeProvider(v as LlmProvider)}
              >
                <SelectTrigger id="provider" data-testid="select-provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PROVIDER_LABEL).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="model">Model</Label>
              {MODEL_PRESETS[form.llmProvider].length > 0 && modelIsPreset ? (
                <Select
                  value={form.llmModel}
                  onValueChange={(v) =>
                    v === CUSTOM_MODEL ? update("llmModel", "") : update("llmModel", v)
                  }
                >
                  <SelectTrigger id="model" data-testid="select-model">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODEL_PRESETS[form.llmProvider].map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                    <SelectItem value={CUSTOM_MODEL}>Custom…</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="model"
                  value={form.llmModel}
                  onChange={(e) => update("llmModel", e.target.value)}
                  placeholder="model name"
                  data-testid="input-model"
                />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="api-key">API key</Label>
            <div className="flex gap-2">
              <Input
                id="api-key"
                type={revealApiKey ? "text" : "password"}
                value={form.llmApiKey === SECRET_UNCHANGED ? "" : form.llmApiKey}
                onChange={(e) => update("llmApiKey", e.target.value)}
                placeholder={apiKeyPlaceholder}
                data-testid="input-api-key"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setRevealApiKey((r) => !r)}
                aria-label={revealApiKey ? "Hide key" : "Show key"}
              >
                {revealApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {serverSettings?.llmApiKeySet
                ? "An encrypted key is stored. Leave blank to keep it; type a new value to replace."
                : "Stored encrypted with AES-256-GCM. The key file is on the server only."}
            </p>
          </div>

          {form.llmProvider === "custom_openai" && (
            <div className="space-y-1.5">
              <Label htmlFor="base-url">Base URL</Label>
              <Input
                id="base-url"
                value={form.llmBaseUrl}
                onChange={(e) => update("llmBaseUrl", e.target.value)}
                placeholder="https://my-openai-compatible-endpoint/v1"
                data-testid="input-base-url"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={testConnection}
              disabled={testing}
              data-testid="btn-test-connection"
            >
              {testing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Testing…
                </>
              ) : (
                "Test connection"
              )}
            </Button>
            {lastTest && (
              <span
                className={`inline-flex items-center gap-1.5 text-xs ${
                  lastTest.ok ? "text-emerald-500" : "text-destructive"
                }`}
                data-testid="text-test-result"
              >
                {lastTest.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {lastTest.ok ? `OK (${lastTest.latencyMs}ms)` : lastTest.message}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ── GitHub ──────────────────────────────────────────────────────── */}
      <Card data-testid="card-github">
        <CardHeader>
          <CardTitle className="text-base">GitHub target</CardTitle>
          <CardDescription>
            Where ReviewLoop pulls commits from and files issues to. Leave the token blank
            to use the server's ambient <code>gh</code> auth.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="repo">Repository</Label>
              <Input
                id="repo"
                value={form.forgeRepo}
                onChange={(e) => update("forgeRepo", e.target.value)}
                placeholder="owner/repo"
                data-testid="input-repo"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="branch">Branch</Label>
              <Input
                id="branch"
                value={form.forgeBranch}
                onChange={(e) => update("forgeBranch", e.target.value)}
                placeholder="main"
                data-testid="input-branch"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="gh-token">GitHub token (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="gh-token"
                type={revealGhToken ? "text" : "password"}
                value={form.githubToken === SECRET_UNCHANGED ? "" : form.githubToken}
                onChange={(e) => update("githubToken", e.target.value)}
                placeholder={ghTokenPlaceholder}
                data-testid="input-gh-token"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setRevealGhToken((r) => !r)}
                aria-label={revealGhToken ? "Hide token" : "Show token"}
              >
                {revealGhToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={testGithub}
              disabled={testingGh}
              data-testid="btn-test-github"
            >
              {testingGh ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking…
                </>
              ) : (
                "Save & test repo access"
              )}
            </Button>
            {lastGh && (
              <span
                className={`inline-flex items-center gap-1.5 text-xs ${
                  lastGh.ok ? "text-emerald-500" : "text-destructive"
                }`}
                data-testid="text-gh-result"
              >
                {lastGh.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {lastGh.message}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ── Reviewer prompt ─────────────────────────────────────────────── */}
      <Card data-testid="card-prompt">
        <CardHeader>
          <CardTitle className="text-base">Reviewer system prompt</CardTitle>
          <CardDescription>
            Sent as the system message to every analysis call. Tune this to change the
            reviewer's voice, framing, or output style.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            value={form.systemPrompt}
            onChange={(e) => update("systemPrompt", e.target.value)}
            rows={10}
            className="font-mono text-xs leading-relaxed"
            data-testid="textarea-system-prompt"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetSystemPrompt}
            data-testid="btn-reset-prompt"
          >
            <RotateCcw className="mr-2 h-3.5 w-3.5" /> Reset to default
          </Button>
        </CardContent>
      </Card>

      {/* ── Auto-pull ───────────────────────────────────────────────────── */}
      <Card data-testid="card-auto-pull">
        <CardHeader>
          <CardTitle className="text-base">Auto-pull schedule</CardTitle>
          <CardDescription>
            When enabled, the server polls GitHub on a cron schedule and runs analysis on
            any new commit. Uses standard 5-field cron syntax.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch
              id="auto-pull"
              checked={form.autoPullEnabled}
              onCheckedChange={(v) => update("autoPullEnabled", v)}
              data-testid="switch-auto-pull"
            />
            <Label htmlFor="auto-pull" className="cursor-pointer">
              Enable auto-pull
            </Label>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cron">Cron expression</Label>
            <Input
              id="cron"
              value={form.autoPullCron}
              onChange={(e) => update("autoPullCron", e.target.value)}
              placeholder="0 * * * *"
              className="font-mono"
              data-testid="input-cron"
              disabled={!form.autoPullEnabled}
            />
            <p className="text-[11px] text-muted-foreground">
              Examples: <code>0 * * * *</code> hourly, <code>*/15 * * * *</code> every 15
              minutes, <code>0 9 * * 1-5</code> weekdays 9am.
            </p>
          </div>
        </CardContent>
      </Card>

      <Separator />

      <div className="flex items-center justify-between">
        <div className="text-xs text-muted-foreground">
          {saveMutation.isPending ? "Saving…" : "Changes apply immediately on save."}
        </div>
        <Button
          onClick={onSave}
          disabled={saveMutation.isPending}
          data-testid="btn-save-settings"
        >
          {saveMutation.isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving…
            </>
          ) : (
            "Save settings"
          )}
        </Button>
      </div>

      <Alert>
        <AlertDescription className="text-xs">
          API keys and tokens are encrypted with AES-256-GCM using a server-only key file
          (<code>.secrets-key</code>). The browser only ever sees a masked preview after
          save.
        </AlertDescription>
      </Alert>
    </div>
  );
}
