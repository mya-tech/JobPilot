"use server";

import { getDb } from "@jobpilot/core/db";
import { updateSettings } from "@jobpilot/core/settings";
import type { Settings, SettingsPatch } from "@jobpilot/core/settings/schema";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

type SaveResult = { ok: true; settings: Settings } | { ok: false; error: string };

export async function saveSettings(patch: SettingsPatch): Promise<SaveResult> {
  try {
    const settings = updateSettings(getDb(), patch, "ui");
    // Other parts of the page read settings too, e.g. the budget bar.
    revalidatePath("/", "layout");
    return { ok: true, settings };
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    const issue = error.issues[0];
    return { ok: false, error: `${issue?.path.join(".")}: ${issue?.message}` };
  }
}
