"use client";

import { type Settings, type SettingsPatch, settingsSchema } from "@jobpilot/core/settings/schema";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { saveSettings } from "./actions";

/** Only what changed, so saving can't undo an edit made elsewhere, e.g. from Claude. */
function getChanges(saved: Settings, draft: Settings): SettingsPatch {
  const patch: Record<string, Record<string, unknown>> = {};
  for (const [section, values] of Object.entries(draft)) {
    const savedValues: Record<string, unknown> = saved[section as keyof Settings];
    const changed = Object.entries(values).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(savedValues[key]),
    );
    if (changed.length > 0) patch[section] = Object.fromEntries(changed);
  }
  return patch;
}

export interface SettingsFormApi {
  draft: Settings;
  setDraft: React.Dispatch<React.SetStateAction<Settings>>;
  /** Value, error and onChange for one setting, to spread on a field. */
  field: <S extends keyof Settings, K extends keyof Settings[S] & string>(
    section: S,
    key: K,
  ) => { value: Settings[S][K]; error: string | undefined; onChange: (value: Settings[S][K]) => void };
}

/**
 * One settings page: its fields, and a save bar once something changed. Every page
 * holds all the settings, but only saves what changed.
 */
export function SettingsForm({ initial, children }: { initial: Settings; children: (form: SettingsFormApi) => React.ReactNode }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  // Changing the key remounts the fields, so they show the new values.
  const [version, setVersion] = useState(0);
  const [saving, startSaving] = useTransition();

  const changes = getChanges(saved, draft);
  const dirty = Object.keys(changes).length > 0;
  const issues = settingsSchema.safeParse(draft).error?.issues ?? [];

  function load(settings: Settings) {
    setSaved(settings);
    setDraft(settings);
    setVersion((v) => v + 1);
  }

  const field: SettingsFormApi["field"] = (section, key) => ({
    value: draft[section][key],
    error: issues.find(({ path }) => path[0] === section && path[1] === key)?.message,
    onChange: (value) => setDraft((d) => ({ ...d, [section]: { ...d[section], [key]: value } })),
  });

  function save(event: React.FormEvent) {
    event.preventDefault();
    startSaving(async () => {
      try {
        const result = await saveSettings(changes);
        if (result.ok) {
          load(result.settings);
          toast.success("Settings saved");
        } else {
          toast.error(`Not saved. ${result.error}`);
        }
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });
  }

  return (
    <form onSubmit={save} noValidate>
      <fieldset key={version} disabled={saving} className="space-y-12">
        {children({ draft, setDraft, field })}
      </fieldset>

      {dirty && (
        <div className="sticky bottom-4 mt-8 flex items-center justify-between gap-3 rounded-full border bg-popover py-2 pr-2 pl-5 shadow-field">
          <p role="status" className="min-w-0 text-small">
            {issues.length > 0 ? "Fix the errors to save" : "Unsaved changes"}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => load(saved)}>
              Discard
            </Button>
            <Button type="submit" disabled={saving || issues.length > 0}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
