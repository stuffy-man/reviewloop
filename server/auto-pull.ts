import cron from "node-cron";
import type { ScheduledTask } from "node-cron";
import type { Settings } from "@shared/schema";

// ── Auto-pull cron runner ────────────────────────────────────────────────────
// Hot-reloadable schedule: applyAutoPullSchedule() can be called on boot and
// after every settings save. It tears down the previous job (if any) and
// installs a fresh one when enabled. If disabled, it just tears down.

let current: { task: ScheduledTask; expr: string } | null = null;

export function applyAutoPullSchedule(settings: Settings, run: () => void): void {
  // Stop any prior job.
  if (current) {
    try {
      current.task.stop();
    } catch {
      /* no-op */
    }
    current = null;
  }
  if (!settings.autoPullEnabled) {
    console.log("[auto-pull] disabled");
    return;
  }
  const expr = settings.autoPullCron?.trim() || "0 * * * *";
  if (!cron.validate(expr)) {
    console.warn(`[auto-pull] invalid cron expression "${expr}"; not scheduling`);
    return;
  }
  const task = cron.schedule(expr, () => {
    console.log(`[auto-pull] firing (${expr})`);
    try {
      run();
    } catch (err) {
      console.error("[auto-pull] handler threw", err);
    }
  });
  current = { task, expr };
  console.log(`[auto-pull] scheduled "${expr}"`);
}

// Returns the active cron expression, or null if no job is running.
export function activeAutoPullExpr(): string | null {
  return current?.expr ?? null;
}
