import { settings, settingsSchema, SECRET_UNCHANGED } from "@shared/schema";
import type { Settings, SettingsUpdate, SettingsMasked } from "@shared/schema";
import { db } from "./db";
import { eq } from "drizzle-orm";
import { encryptSecret, decryptSecret, maskSecret } from "./crypto";

// ── Settings store ───────────────────────────────────────────────────────────
// Single-row table (id=1). The JSON `value` column holds the full settings
// object; secrets inside are encrypted before write and decrypted on read.
//
// Env vars are the *fallback* for an unset field, so a fresh deployment with
// FORGE_REPO / ANTHROPIC_API_KEY env vars still works without ever opening the
// settings page.

const ROW_ID = 1;

// Env-var fallbacks. Used to seed the row on first boot, and to fill in any
// secret that the user hasn't set in the DB yet.
function envDefaults(): Partial<Settings> {
  const reviewModel = process.env.REVIEW_MODEL?.trim();
  const provider: Settings["llmProvider"] = reviewModel
    ? /^claude/i.test(reviewModel)
      ? "anthropic"
      : "openai"
    : "anthropic";
  const envApiKey =
    provider === "anthropic"
      ? process.env.ANTHROPIC_API_KEY
      : process.env.OPENAI_API_KEY;
  return {
    llmProvider: provider,
    llmApiKey: envApiKey || "",
    llmModel: reviewModel || (provider === "anthropic" ? "claude-sonnet-4-5" : "gpt-4.1-mini"),
    forgeRepo: process.env.FORGE_REPO || "stuffy-man/forge",
    forgeBranch: process.env.FORGE_BRANCH || "master",
    githubToken: process.env.GH_TOKEN || "",
  };
}

// Cached in-memory copy of decrypted settings, refreshed on every save. Reads
// hit the DB once at boot and then this cache; this keeps per-request overhead
// to a single object dereference.
let cache: Settings | null = null;

function readRow(): Settings {
  const row = db.select().from(settings).where(eq(settings.id, ROW_ID)).get();
  if (!row) {
    const seeded = settingsSchema.parse(envDefaults());
    writeRow(seeded);
    return seeded;
  }
  let parsed: Settings;
  try {
    const raw = JSON.parse(row.value);
    parsed = settingsSchema.parse({
      ...raw,
      llmApiKey: raw.llmApiKey ? decryptSecret(raw.llmApiKey) : "",
      githubToken: raw.githubToken ? decryptSecret(raw.githubToken) : "",
    });
  } catch (err) {
    console.error("[settings] Stored row is unreadable, reseeding.", err);
    parsed = settingsSchema.parse(envDefaults());
    writeRow(parsed);
  }
  return parsed;
}

function writeRow(s: Settings): void {
  const toStore = {
    ...s,
    llmApiKey: s.llmApiKey ? encryptSecret(s.llmApiKey) : "",
    githubToken: s.githubToken ? encryptSecret(s.githubToken) : "",
  };
  const value = JSON.stringify(toStore);
  const now = Date.now();
  const existing = db.select().from(settings).where(eq(settings.id, ROW_ID)).get();
  if (existing) {
    db.update(settings).set({ value, updatedAt: now }).where(eq(settings.id, ROW_ID)).run();
  } else {
    db.insert(settings).values({ id: ROW_ID, value, updatedAt: now }).run();
  }
}

export function getSettings(): Settings {
  if (!cache) cache = readRow();
  return cache;
}

export function saveSettings(update: SettingsUpdate): Settings {
  const current = getSettings();
  // Sentinel handling: secrets coming in as "__unchanged__" keep their old value.
  const merged: Settings = {
    ...current,
    ...update,
    llmApiKey:
      update.llmApiKey === undefined || update.llmApiKey === SECRET_UNCHANGED
        ? current.llmApiKey
        : update.llmApiKey,
    githubToken:
      update.githubToken === undefined || update.githubToken === SECRET_UNCHANGED
        ? current.githubToken
        : update.githubToken,
  };
  const validated = settingsSchema.parse(merged);
  writeRow(validated);
  cache = validated;
  return validated;
}

export function maskedView(s: Settings): SettingsMasked {
  const { llmApiKey, githubToken, ...rest } = s;
  return {
    ...rest,
    llmApiKeyMasked: maskSecret(llmApiKey),
    githubTokenMasked: maskSecret(githubToken),
    llmApiKeySet: !!llmApiKey,
    githubTokenSet: !!githubToken,
  };
}

// Force-reload from disk; useful in tests or after manual DB edits.
export function reloadSettings(): Settings {
  cache = readRow();
  return cache;
}
