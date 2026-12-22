"use client";

import { DEFAULT_SCORING_MODELS, DEFAULT_TAILORING_MODELS, type Settings } from "@jobpilot/core/settings/schema";
import { ListField, NumberField, Section, SelectField, SwitchField, TextField, TimeField } from "./fields";
import { SettingsForm } from "./settings-form";

interface Props {
  initial: Settings;
}

export function FiltersSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ draft, field }) => (
        <Section>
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
      )}
    </SettingsForm>
  );
}

export function SourcesSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ draft, field }) => (
        <Section title="Adzuna" description="Adzuna lists jobs from many sites, with a short excerpt of each. Its links are never opened.">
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
        </Section>
      )}
    </SettingsForm>
  );
}

export function DiscoverySettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ field }) => (
        <Section>
          <NumberField
            label="Company boards to look for per fetch"
            hint="New companies from Adzuna jobs. The rest wait for the next fetch. 0 turns this off."
            {...field("sources", "maxBoardSearchesPerFetch")}
          />
        </Section>
      )}
    </SettingsForm>
  );
}

export function AiSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ draft, setDraft, field }) => (
        <Section>
          <SelectField
            label="Provider"
            options={{ openrouter: "OpenRouter", anthropic: "Anthropic" }}
            {...field("ai", "provider")}
            // Each provider has its own name for a model, so switching also picks its Haiku.
            onChange={(provider) =>
              setDraft((d) => ({ ...d, ai: { provider, scoringModel: DEFAULT_SCORING_MODELS[provider], chatModel: "", tailoringModel: "" } }))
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
          <TextField
            key={`chat-${draft.ai.provider}`}
            label="Chat model"
            hint={`For the chat on the home page. Empty: ${DEFAULT_SCORING_MODELS[draft.ai.provider]}. A model that supports tool calling.`}
            {...field("ai", "chatModel")}
          />
          <TextField
            key={`tailoring-${draft.ai.provider}`}
            label="Tailoring model"
            hint={`Writes and checks tailored resumes, so a stronger model than scoring. Empty: ${DEFAULT_TAILORING_MODELS[draft.ai.provider]}.`}
            {...field("ai", "tailoringModel")}
          />
          <NumberField
            label="Requests at the same time"
            hint="1 to 10. Lower it if the provider keeps hitting its rate limit."
            {...field("scoring", "concurrency")}
          />
        </Section>
      )}
    </SettingsForm>
  );
}

export function MatchSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ field }) => (
        <>
          <Section title="Match">
            <NumberField
              label="Minimum match score"
              hint="Jobs below this (0–100) aren't tailored or applied to."
              {...field("scoring", "minFitScore")}
            />
            <SwitchField
              label="Score new jobs after each fetch"
              hint="Only jobs that pass your filters, within the monthly budget."
              {...field("scoring", "autoScoreAfterFetch")}
            />
          </Section>
          <Section title="Priority">
            <NumberField
              label="High priority from"
              hint="Priority at or above this can be High. Each job's page shows its priority number."
              {...field("scoring", "priorityHighMin")}
            />
            <NumberField
              label="High also needs a match of"
              hint="70 is a Good match. Fresher jobs never make a weaker match High."
              {...field("scoring", "highMinMatch")}
            />
            <NumberField label="Medium priority from" hint="Below this is Low." {...field("scoring", "priorityMediumMin")} />
            <NumberField
              label="Medium also needs a match of"
              hint="55 is a Stretch. A Weak match is always Low."
              {...field("scoring", "mediumMinMatch")}
            />
          </Section>
          <Section title="Freshness" description="The match score is multiplied by the weight of the job's freshness.">
            <NumberField label="🔴 Fresh: up to (hours)" {...field("freshness", "priorityMaxHours")} />
            <NumberField label="🟠 Recent: up to (hours)" {...field("freshness", "importantMaxHours")} />
            <NumberField label="🟡 This week: up to (hours)" {...field("freshness", "normalMaxHours")} />
            <NumberField label="🔴 Fresh weight" step={0.05} {...field("freshness", "priorityWeight")} />
            <NumberField label="🟠 Recent weight" step={0.05} {...field("freshness", "importantWeight")} />
            <NumberField label="🟡 This week weight" step={0.05} {...field("freshness", "normalWeight")} />
            <NumberField label="⚪ Older weight" hint="Anything older than This week." step={0.05} {...field("freshness", "lowWeight")} />
          </Section>
        </>
      )}
    </SettingsForm>
  );
}

export function BudgetSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ field }) => (
        <Section title="Budget">
          <NumberField
            label="Monthly budget (US dollars)"
            hint="Scoring stops when it's reached. 0 turns off paid scoring."
            step={0.5}
            {...field("scoring", "monthlyBudget")}
          />
        </Section>
      )}
    </SettingsForm>
  );
}

export function LimitsSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ field }) => (
        <>
          <Section title="Application limits">
            <NumberField label="Daily cap" {...field("caps", "dailyCap")} />
            <NumberField
              label="Score to go past the daily cap"
              hint="Minimum match score for a fresh (🔴) job to go past the cap."
              {...field("caps", "overrideMinScore")}
            />
            <NumberField label="Absolute daily maximum" hint="Never exceeded, even for priority jobs." {...field("caps", "hardMax")} />
            <NumberField label="Per company, every 7 days" {...field("caps", "maxPerCompanyPer7Days")} />
          </Section>
          <Section title="Auto-submit" description="When off, forms are filled in but never sent (dry-run).">
            <SwitchField label="Greenhouse" {...field("autoSubmit", "greenhouse")} />
            <SwitchField label="Lever" {...field("autoSubmit", "lever")} />
            <SwitchField label="Ashby" {...field("autoSubmit", "ashby")} />
          </Section>
        </>
      )}
    </SettingsForm>
  );
}

export function EmailSettings({ initial }: Props) {
  return (
    <SettingsForm initial={initial}>
      {({ draft, field }) => (
        <Section>
          <TimeField label="Morning digest" hint="Toronto time." {...field("emails", "digestTime")} />
          <SwitchField
            label="Instant emails"
            hint="For 🔴 Priority jobs that you need to apply to yourself."
            {...field("emails", "instantEnabled")}
          />
          {draft.emails.instantEnabled && <NumberField label="Minimum match score" {...field("emails", "instantMinScore")} />}
        </Section>
      )}
    </SettingsForm>
  );
}
