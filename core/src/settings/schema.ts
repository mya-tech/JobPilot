import { z } from "zod";

const keywordList = z.array(z.string().trim().min(1)).max(200);
const number = () => z.number("Enter a number");
const score = number().int().min(0).max(100);
const weight = number().min(0).max(2);
const hours = number().int().positive();
const count = number().int().min(0).max(1000);

export const AI_PROVIDERS = ["openrouter", "anthropic"] as const;
/** Claude Haiku 5.5 under each provider's own name for it. */
export const DEFAULT_SCORING_MODELS = {
  openrouter: "anthropic/claude-haiku-5.5",
  anthropic: "claude-haiku-5-5",
} as const;
/** Claude Sonnet 5.5: tailoring is worth a stronger model than scoring. */
export const DEFAULT_TAILORING_MODELS = {
  openrouter: "anthropic/claude-sonnet-5.5",
  anthropic: "claude-sonnet-5-5",
} as const;

const sections = {
  filters: z.object({
    titles: keywordList.min(1, "Add at least one"),
    locations: keywordList.min(1, "Add at least one"),
    excludeKeywords: keywordList,
    skipAboveYearsEnabled: z.boolean(),
    skipAboveYears: number().int().min(0).max(50),
    /** Older jobs are skipped as "too old". Counted from the posting date, or the day it was found. */
    maxJobAgeDays: number().int().min(1).max(365),
  }),
  scoring: z.object({
    minFitScore: score,
    /** US dollars per calendar month in Toronto. Scoring stops when it's reached. */
    monthlyBudget: number().min(0).max(1000),
    /** Scores the new jobs of each fetch. */
    autoScoreAfterFetch: z.boolean(),
    /** Requests sent to the AI at the same time. */
    concurrency: number().int().min(1).max(10),
    /** Priority at or above this is "High". Set so about the top 15% are. */
    priorityHighMin: number().min(0).max(300),
    /** Priority at or above this is "Medium". Below is "Low". */
    priorityMediumMin: number().min(0).max(300),
    /** "High" also needs at least this match (70: a Good match). */
    highMinMatch: score,
    /** "Medium" also needs at least this match (55: a Stretch). Weaker matches are "Low". */
    mediumMinMatch: score,
  }),
  ai: z.object({
    provider: z.enum(AI_PROVIDERS),
    /** The model id as the provider spells it. */
    scoringModel: z.string().trim().min(1, "Enter a model id").max(200),
    /** For the chat on the home page. Empty: Claude Haiku 5.5, like DEFAULT_SCORING_MODELS. */
    chatModel: z.string().trim().max(200),
    /** For tailoring resumes: a stronger model. Empty: DEFAULT_TAILORING_MODELS. */
    tailoringModel: z.string().trim().max(200),
  }),
  /** Each limit is the maximum age, in hours, of a job in that tier. */
  freshness: z.object({
    priorityMaxHours: hours,
    importantMaxHours: hours,
    normalMaxHours: hours,
    priorityWeight: weight,
    importantWeight: weight,
    normalWeight: weight,
    lowWeight: weight,
  }),
  caps: z.object({
    dailyCap: count,
    overrideMinScore: score,
    hardMax: count,
    maxPerCompanyPer7Days: count,
  }),
  sources: z.object({
    adzunaEnabled: z.boolean(),
    /** Adzuna plans limit the number of calls, and the trial has very few. */
    adzunaMaxCallsPerRun: number().int().min(1).max(100),
    /** Companies whose own board is looked for in one fetch. 0 turns the search off. */
    maxBoardSearchesPerFetch: number().int().min(0).max(100),
  }),
  autoSubmit: z.object({
    greenhouse: z.boolean(),
    lever: z.boolean(),
    ashby: z.boolean(),
  }),
  emails: z.object({
    digestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM, e.g. 08:00"),
    instantEnabled: z.boolean(),
    instantMinScore: score,
  }),
};

export const settingsSchema = z.object(sections).superRefine((s, ctx) => {
  const { priorityMaxHours, importantMaxHours, normalMaxHours } = s.freshness;
  if (importantMaxHours <= priorityMaxHours) {
    ctx.addIssue({
      code: "custom",
      path: ["freshness", "importantMaxHours"],
      message: "Must be higher than the Fresh limit",
    });
  }
  if (normalMaxHours <= importantMaxHours) {
    ctx.addIssue({
      code: "custom",
      path: ["freshness", "normalMaxHours"],
      message: "Must be higher than the Recent limit",
    });
  }
  // OpenRouter ids have the maker in front, "anthropic/claude-haiku-5.5". Anthropic's don't.
  if (s.ai.scoringModel.includes("/") !== (s.ai.provider === "openrouter")) {
    ctx.addIssue({
      code: "custom",
      path: ["ai", "scoringModel"],
      message: `Not a ${s.ai.provider === "openrouter" ? "OpenRouter" : "Anthropic"} model id, e.g. ${DEFAULT_SCORING_MODELS[s.ai.provider]}`,
    });
  }
  for (const key of ["chatModel", "tailoringModel"] as const) {
    if (s.ai[key] && s.ai[key].includes("/") !== (s.ai.provider === "openrouter")) {
      ctx.addIssue({
        code: "custom",
        path: ["ai", key],
        message: `Not a ${s.ai.provider === "openrouter" ? "OpenRouter" : "Anthropic"} model id, e.g. ${(key === "chatModel" ? DEFAULT_SCORING_MODELS : DEFAULT_TAILORING_MODELS)[s.ai.provider]}`,
      });
    }
  }
  if (s.scoring.priorityHighMin <= s.scoring.priorityMediumMin) {
    ctx.addIssue({
      code: "custom",
      path: ["scoring", "priorityHighMin"],
      message: "Must be higher than the Medium threshold",
    });
  }
  if (s.scoring.highMinMatch <= s.scoring.mediumMinMatch) {
    ctx.addIssue({
      code: "custom",
      path: ["scoring", "highMinMatch"],
      message: "Must be higher than the Medium match",
    });
  }
  if (s.caps.hardMax < s.caps.dailyCap) {
    ctx.addIssue({
      code: "custom",
      path: ["caps", "hardMax"],
      message: "Can't be lower than the daily cap",
    });
  }
});

/** Any subset of settings. Unknown keys are rejected, so a typo can't pass silently. */
export const settingsPatchSchema = z
  .strictObject({
    filters: sections.filters.partial().strict(),
    scoring: sections.scoring.partial().strict(),
    ai: sections.ai.partial().strict(),
    freshness: sections.freshness.partial().strict(),
    caps: sections.caps.partial().strict(),
    sources: sections.sources.partial().strict(),
    autoSubmit: sections.autoSubmit.partial().strict(),
    emails: sections.emails.partial().strict(),
  })
  .partial();

export type Settings = z.infer<typeof settingsSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = {
  filters: {
    titles: [
      "software developer",
      "software engineer",
      "full stack",
      "junior developer",
      "new grad",
      "web developer",
      "frontend",
      "backend",
      "AI engineer",
      "ML engineer",
      "machine learning engineer",
      "application developer",
      "java developer",
      "AI developer",
      "développeur logiciel",
      "développeur web",
      "ingénieur logiciel",
      "ingénieur IA",
      "développeur IA",
      "programmeur",
    ],
    locations: [
      "Toronto",
      "Mississauga",
      "Markham",
      "Brampton",
      "Vaughan",
      "Richmond Hill",
      "Oakville",
      "Montréal",
      "Québec City",
      "Remote Canada",
    ],
    excludeKeywords: ["senior", "sr", "staff", "lead", "principal", "manager", "director"],
    skipAboveYearsEnabled: false,
    skipAboveYears: 5,
    maxJobAgeDays: 30,
  },
  scoring: {
    minFitScore: 60,
    monthlyBudget: 5,
    autoScoreAfterFetch: true,
    concurrency: 5,
    priorityHighMin: 40,
    priorityMediumMin: 20,
    highMinMatch: 70,
    mediumMinMatch: 55,
  },
  ai: { provider: "openrouter", scoringModel: DEFAULT_SCORING_MODELS.openrouter, chatModel: "", tailoringModel: "" },
  freshness: {
    priorityMaxHours: 24,
    importantMaxHours: 48,
    normalMaxHours: 168,
    priorityWeight: 1,
    importantWeight: 0.9,
    normalWeight: 0.75,
    lowWeight: 0.5,
  },
  caps: { dailyCap: 20, overrideMinScore: 85, hardMax: 30, maxPerCompanyPer7Days: 3 },
  sources: { adzunaEnabled: true, adzunaMaxCallsPerRun: 5, maxBoardSearchesPerFetch: 20 },
  autoSubmit: { greenhouse: false, lever: false, ashby: false },
  emails: { digestTime: "08:00", instantEnabled: true, instantMinScore: 85 },
};

/** The chat model, or the provider's Haiku when none is set. */
export const getChatModel = (ai: Settings["ai"]) => ai.chatModel || DEFAULT_SCORING_MODELS[ai.provider];

/** The tailoring model, or the provider's Sonnet when none is set. */
export const getTailoringModel = (ai: Settings["ai"]) => ai.tailoringModel || DEFAULT_TAILORING_MODELS[ai.provider];
