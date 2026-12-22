import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { type ACTORS, changeLog, settings } from "../db/schema";
import { DEFAULT_SETTINGS, type Settings, settingsPatchSchema, settingsSchema } from "./schema";

const ROW_ID = 1;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Objects merge key by key. Anything else, including arrays, is replaced. */
function deepMerge(base: unknown, override: unknown): unknown {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) merged[key] = deepMerge(base[key], value);
  return merged;
}

/**
 * Saved values on top of the defaults, so a setting added later gets its default
 * without a migration. Throws if a saved value is invalid: running with the wrong
 * caps is worse than stopping.
 */
export function getSettings(db: Pick<Db, "select">): Settings {
  const row = db.select().from(settings).where(eq(settings.id, ROW_ID)).get();
  return settingsSchema.parse(deepMerge(DEFAULT_SETTINGS, row?.data));
}

/** Throws a ZodError if the patch, or the settings it would produce, are invalid. */
export function updateSettings(db: Db, patch: unknown, actor: (typeof ACTORS)[number]): Settings {
  const validPatch = settingsPatchSchema.parse(patch);
  // "immediate" takes the write lock before reading, so two processes saving at
  // the same time can't overwrite each other's change.
  return db.transaction(
    (tx) => {
      const before = getSettings(tx);
      const after = settingsSchema.parse(deepMerge(before, validPatch));
      const updatedAt = new Date();
      tx.insert(settings)
        .values({ id: ROW_ID, data: after, updatedAt })
        .onConflictDoUpdate({ target: settings.id, set: { data: after, updatedAt } })
        .run();
      tx.insert(changeLog).values({ actor, action: "update_settings", before, after }).run();
      return after;
    },
    { behavior: "immediate" },
  );
}

/** The settings a patch would produce, without saving. Throws a ZodError like updateSettings. */
export function previewSettings(db: Pick<Db, "select">, patch: unknown): { before: Settings; after: Settings } {
  const validPatch = settingsPatchSchema.parse(patch);
  const before = getSettings(db);
  return { before, after: settingsSchema.parse(deepMerge(before, validPatch)) };
}
