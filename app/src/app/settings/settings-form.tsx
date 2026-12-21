"use client";

import {
  DEFAULT_SCORING_MODELS,
  type Settings,
  type SettingsPatch,
  settingsSchema,
} from "@jobpilot/core/settings/schema";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { saveSettings } from "./actions";
import { ListField, NumberField, Section, SelectField, SwitchField, TextField, TimeField } from "./fields";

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

export function SettingsForm({ initial }: { initial: Settings }) {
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

  function field<S extends keyof Settings, K extends keyof Settings[S] & string>(section: S, key: K) {
    return {
      value: draft[section][key],
      error: issues.find(({ path }) => path[0] === section && path[1] === key)?.message,
      onChange: (value: Settings[S][K]) =>
        setDraft((d) => ({ ...d, [section]: { ...d[section], [key]: value } })),
    };
  }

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
      <fieldset key={version} disabled={saving} className="space-y-5">
        <Section title="Job filters" description="One entry per line.">
          <ListField label="Job titles" {...field("filters", "titles")} />
          <ListField label="Locations" {...field("filters", "locations")} />
          <ListField
            label="Excluded keywords"
            hint="Jobs with any of these in the title are skipped."
            {...field("filters", "excludeKeywords")}
          />
          <SwitchField
            label="Skip jobs that ask for too much experience"
            hint="When off, they only score a little lower."
            {...field("filters", "skipAboveYearsEnabled")}
          />
          {draft.filters.skipAboveYearsEnabled && (
            <NumberField label="Skip above (years)" {...field("filters", "skipAboveYears")} />
          )}
          <NumberField
            label="Maximum job age (days)"
            hint="Older jobs are skipped as “too old”, from the posting date or the day they were found. Shortlisted and applied jobs stay."
            {...field("filters", "maxJobAgeDays")}
          />
        </Section>

        <Section title="Adzuna">
          <SwitchField
            label="Search Adzuna"
            hint="Needs the two Adzuna keys in .env.local."
            {...field("sources", "adzunaEnabled")}
          />
          {draft.sources.adzunaEnabled && (
            <NumberField
              label="Maximum calls per fetch"
              hint="Each call returns up to 50 jobs and counts towards your Adzuna plan."
              {...field("sources", "adzunaMaxCallsPerRun")}
            />
          )}
          <NumberField
            label="Company boards to look for per fetch"
            hint="For Adzuna jobs, JobPilot looks for the company's own job board to get the full description. The rest wait for the next fetch. 0 turns this off."
            {...field("sources", "maxBoardSearchesPerFetch")}
          />
        </Section>

        <Section title="Scoring">
          <NumberField
            label="Minimum match score"
            hint="Jobs below this (0–100) aren't tailored or applied to."
            {...field("scoring", "minFitScore")}
          />
          <NumberField
            label="Monthly budget (US dollars)"
            hint="Scoring stops when it's reached. 0 turns off paid scoring."
            step={0.5}
            {...field("scoring", "monthlyBudget")}
          />
          <SwitchField
            label="Score new jobs after each fetch"
            hint="Only jobs that pass your filters, within the monthly budget."
            {...field("scoring", "autoScoreAfterFetch")}
          />
          <NumberField
            label="High priority from"
            hint="Priority at or above this can be High. Each job's page shows its priority number."
            step={1}
            {...field("scoring", "priorityHighMin")}
          />
          <NumberField
            label="High also needs a match of"
            hint="70 is a Good match. Fresher jobs never make a weaker match High."
            {...field("scoring", "highMinMatch")}
          />
          <NumberField
            label="Medium priority from"
            hint="Below this is Low."
            step={1}
            {...field("scoring", "priorityMediumMin")}
          />
          <NumberField
            label="Medium also needs a match of"
            hint="55 is a Stretch. A Weak match is always Low."
            {...field("scoring", "mediumMinMatch")}
          />
          <NumberField
            label="Requests at the same time"
            hint="1 to 10. Lower it if the provider keeps hitting its rate limit."
            {...field("scoring", "concurrency")}
          />
        </Section>

        <Section title="AI" description="Used to score jobs. The key goes in .env.local.">
          <SelectField
            label="Provider"
            options={{ openrouter: "OpenRouter", anthropic: "Anthropic" }}
            {...field("ai", "provider")}
            // Each provider has its own name for a model, so switching also picks its Haiku.
            onChange={(provider) =>
              setDraft((d) => ({ ...d, ai: { provider, scoringModel: DEFAULT_SCORING_MODELS[provider] } }))
            }
          />
          <TextField
            key={draft.ai.provider}
            label="Scoring model"
            hint={
              draft.ai.provider === "openrouter"
                ? "As listed on openrouter.ai/models. A cheap, fast model is enough."
                : "Anthropic's model id. Its price must be in core/src/scoring/cost.ts."
            }
            {...field("ai", "scoringModel")}
          />
        </Section>

        <Section
          title="Freshness"
          description="Priority = match × freshness weight × watchlist boost, × 1.3 if you shortlisted the job."
        >
          <NumberField label="🔴 Fresh: up to (hours)" {...field("freshness", "priorityMaxHours")} />
          <NumberField label="🟠 Recent: up to (hours)" {...field("freshness", "importantMaxHours")} />
          <NumberField label="🟡 This week: up to (hours)" {...field("freshness", "normalMaxHours")} />
          <NumberField
            label="🔴 Fresh weight"
            hint="The match score is multiplied by the weight of its freshness. Anything older is ⚪."
            step={0.05}
            {...field("freshness", "priorityWeight")}
          />
          <NumberField label="🟠 Recent weight" step={0.05} {...field("freshness", "importantWeight")} />
          <NumberField label="🟡 This week weight" step={0.05} {...field("freshness", "normalWeight")} />
          <NumberField label="⚪ Older weight" step={0.05} {...field("freshness", "lowWeight")} />
        </Section>

        <Section title="Application limits">
          <NumberField label="Daily cap" {...field("caps", "dailyCap")} />
          <NumberField
            label="Score to go past the daily cap"
            hint="Minimum match score for a fresh (🔴) job to go past the cap."
            {...field("caps", "overrideMinScore")}
          />
          <NumberField
            label="Absolute daily maximum"
            hint="Never exceeded, even for priority jobs."
            {...field("caps", "hardMax")}
          />
          <NumberField label="Per company, every 7 days" {...field("caps", "maxPerCompanyPer7Days")} />
        </Section>

        <Section
          title="Auto-submit"
          description="When off, forms are filled in but never sent (dry-run)."
        >
          <SwitchField label="Greenhouse" {...field("autoSubmit", "greenhouse")} />
          <SwitchField label="Lever" {...field("autoSubmit", "lever")} />
          <SwitchField label="Ashby" {...field("autoSubmit", "ashby")} />
        </Section>

        <Section title="Emails">
          <TimeField label="Morning digest" hint="Toronto time." {...field("emails", "digestTime")} />
          <SwitchField
            label="Instant emails"
            hint="For 🔴 Priority jobs that you need to apply to yourself."
            {...field("emails", "instantEnabled")}
          />
          {draft.emails.instantEnabled && (
            <NumberField label="Minimum match score" {...field("emails", "instantMinScore")} />
          )}
        </Section>
      </fieldset>

      {dirty && (
        <div className="sticky bottom-4 mt-5 flex items-center justify-between gap-3 rounded-xl border bg-popover p-3 pl-5">
          <p role="status" className="text-sm">
            {issues.length > 0 ? "Fix the errors to save" : "Unsaved changes"}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => load(saved)}>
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
