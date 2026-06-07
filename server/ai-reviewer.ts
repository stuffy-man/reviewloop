import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import type { FetchedCommit } from "./github";
import type { LlmProvider, Settings } from "@shared/schema";
import { DEFAULT_SYSTEM_PROMPT } from "@shared/schema";

// ── Model-agnostic AI analyzer ───────────────────────────────────────────────
// Anthropic models go through the Messages API; every other provider goes
// through OpenAI-compatible `chat.completions` (works for OpenAI, Perplexity
// Sonar, Groq, Together, local Ollama, etc — anything that speaks the
// OpenAI chat schema). The base URL and model name are settings, not env.
//
// Inputs come from the settings store; nothing here reads process.env so the
// user can hot-swap providers from the UI without restarting.

interface RawNextStep {
  category?: string;
  priority?: string;
  title: string;
  body?: string;
  rationale?: string;
}

interface RawAnalysis {
  assessment: string;
  health: string;
  score: number;
  nextSteps: RawNextStep[];
}

export interface AiAnalysisResult {
  assessment: string;
  health: string;
  score: number;
  nextSteps: {
    category: string;
    priority: string;
    title: string;
    body: string;
    rationale: string;
  }[];
}

// Provider-specific defaults for base URLs and "ping" models. The ping model
// is the one used for the lightweight "Test connection" call when the user
// hasn't entered one yet.
const PROVIDER_BASE_URLS: Record<LlmProvider, string> = {
  anthropic: "", // SDK handles it
  openai: "https://api.openai.com/v1",
  perplexity: "https://api.perplexity.ai",
  custom_openai: "", // must be supplied
};

export function baseUrlFor(
  provider: LlmProvider,
  override: string | undefined,
): string {
  if (override && override.trim()) return override.trim();
  return PROVIDER_BASE_URLS[provider];
}

function buildInput(c: FetchedCommit): string {
  const fileList = c.files
    .map((f) => `- ${f.name} (${f.status}, +${f.additions}/-${f.deletions})`)
    .join("\n");
  const parts = [
    `# Commit ${c.sha.slice(0, 8)} by ${c.author}`,
    `Date: ${c.committedAt}`,
    ``,
    `## Commit message`,
    c.message,
    ``,
    `## Changed files (${c.files.length}, +${c.additions}/-${c.deletions})`,
    fileList || "(no file metadata)",
  ];
  if (c.patch && c.patch.trim()) {
    parts.push(``, `## Diff (may be truncated)`, "```diff", c.patch.trim(), "```");
  }
  parts.push(
    ``,
    `Return ONLY a JSON object matching this exact shape (no markdown fences, no commentary):`,
    `{"assessment": string, "health": "on-track"|"needs-attention"|"at-risk", "score": number, "nextSteps": [{"category": string, "priority": "high"|"medium"|"low", "title": string, "body": string, "rationale": string}]}`,
  );
  return parts.join("\n");
}

function coerce(raw: RawAnalysis): AiAnalysisResult {
  const allowedHealth = ["on-track", "needs-attention", "at-risk"];
  const health = allowedHealth.includes(raw.health) ? raw.health : "needs-attention";
  let score = Math.round(Number(raw.score));
  if (!Number.isFinite(score)) score = 70;
  score = Math.max(0, Math.min(100, score));
  const allowedCat = ["feature", "fix", "refactor", "test", "docs", "chore", "risk"];
  const nextSteps = (raw.nextSteps || [])
    .filter((s) => s && typeof s.title === "string" && s.title.trim())
    .map((s) => ({
      category: allowedCat.includes((s.category || "").toLowerCase())
        ? (s.category as string).toLowerCase()
        : "feature",
      priority: ["high", "medium", "low"].includes((s.priority || "").toLowerCase())
        ? (s.priority as string).toLowerCase()
        : "medium",
      title: s.title.trim(),
      body: (s.body || "").trim() || s.title.trim(),
      rationale: (s.rationale || "").trim(),
    }));
  return {
    assessment: (raw.assessment || "").trim() || "No assessment returned.",
    health,
    score,
    nextSteps,
  };
}

function extractJson(text: string): RawAnalysis {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  }
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  return JSON.parse(t) as RawAnalysis;
}

// ── Provider calls ───────────────────────────────────────────────────────────
// Each returns the raw assistant text; the caller extracts JSON.

interface CallParams {
  provider: LlmProvider;
  model: string;
  apiKey: string;
  baseUrl: string;
  systemPrompt: string;
  userInput: string;
  maxTokens?: number;
}

async function callAnthropic(p: CallParams): Promise<string> {
  if (!p.apiKey) throw new Error("Anthropic API key is not configured. Add it in Settings.");
  const client = new Anthropic({ apiKey: p.apiKey });
  const message = await client.messages.create({
    model: p.model,
    max_tokens: p.maxTokens ?? 3072,
    system: p.systemPrompt,
    messages: [{ role: "user", content: p.userInput }],
  });
  return (message.content || [])
    .map((block: any) => (block?.type === "text" ? block.text : ""))
    .join("");
}

async function callOpenAICompat(p: CallParams): Promise<string> {
  if (!p.apiKey) throw new Error(`${p.provider} API key is not configured. Add it in Settings.`);
  const baseURL = baseUrlFor(p.provider, p.baseUrl);
  if (!baseURL) {
    throw new Error(
      "Base URL is required for the 'custom_openai' provider. Set it in Settings.",
    );
  }
  const client = new OpenAI({ apiKey: p.apiKey, baseURL });
  // Most OpenAI-compatible providers respect response_format json_object; if a
  // particular one doesn't, extractJson() still strips fences as a fallback.
  // We don't pass response_format for custom_openai (unknown capabilities) or
  // perplexity (their JSON modes are schema-based, not json_object).
  const useJsonObject = p.provider === "openai";
  const completion = await client.chat.completions.create({
    model: p.model,
    max_tokens: p.maxTokens ?? 3072,
    messages: [
      { role: "system", content: p.systemPrompt },
      { role: "user", content: p.userInput },
    ],
    ...(useJsonObject ? { response_format: { type: "json_object" } } : {}),
  });
  return completion.choices?.[0]?.message?.content || "";
}

function callForProvider(p: CallParams): Promise<string> {
  if (p.provider === "anthropic") return callAnthropic(p);
  return callOpenAICompat(p);
}

export async function analyzeCommit(
  c: FetchedCommit,
  settings: Settings,
): Promise<AiAnalysisResult> {
  const input = buildInput(c);
  const text = await callForProvider({
    provider: settings.llmProvider,
    model: settings.llmModel,
    apiKey: settings.llmApiKey,
    baseUrl: settings.llmBaseUrl,
    systemPrompt: settings.systemPrompt || DEFAULT_SYSTEM_PROMPT,
    userInput: input,
  });
  if (!text || !text.trim()) {
    throw new Error("AI returned an empty response.");
  }
  const raw = extractJson(text);
  return coerce(raw);
}

// Lightweight ping used by the "Test connection" button. Sends a 1-token-ish
// prompt; returns the assistant text (often "ok") and never throws on empty.
export async function pingProvider(
  candidate: Pick<Settings, "llmProvider" | "llmApiKey" | "llmBaseUrl" | "llmModel">,
): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  const started = Date.now();
  try {
    const text = await callForProvider({
      provider: candidate.llmProvider,
      model: candidate.llmModel,
      apiKey: candidate.llmApiKey,
      baseUrl: candidate.llmBaseUrl,
      systemPrompt: "Reply with the single word 'ok'.",
      userInput: "ping",
      maxTokens: 16,
    });
    const latencyMs = Date.now() - started;
    return {
      ok: true,
      message: text?.trim().slice(0, 200) || "(empty response)",
      latencyMs,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || String(err),
      latencyMs: Date.now() - started,
    };
  }
}
