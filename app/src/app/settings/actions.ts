"use server";

import { getDb } from "@jobpilot/core/db";
import { updateSettings } from "@jobpilot/core/settings";
import type { Settings, SettingsPatch } from "@jobpilot/core/settings/schema";
import { ZodError } from "zod";

type SaveResult = { ok: true; settings: Settings } | { ok: false; error: string };

export async function saveSettings(patch: SettingsPatch): Promise<SaveResult> {
  try {
    return { ok: true, settings: updateSettings(getDb(), patch, "ui") };
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    const issue = error.issues[0];
    return { ok: false, error: `${issue?.path.join(".")}: ${issue?.message}` };
  }
}
