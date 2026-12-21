import { z } from "zod";

/**
 * A field I haven't filled in yet. Valid in the files, but never sent to an employer.
 * Uppercase only, so a project called "Todo app" isn't mistaken for one.
 */
export const isMissing = (value: string | null | undefined) =>
  value == null || value.trim() === "" || /^TODO\b/.test(value.trim());

const orTodo = <T extends z.ZodType>(schema: T) =>
  z.union([schema, z.string().refine(isMissing)]);

export const id = z.string().min(1, "Required");
const tags = z.array(z.string()).default([]);
const exclude = z.boolean().default(false);
const month = z
  .string()
  .refine((v) => isMissing(v) || /^\d{4}-(0[1-9]|1[0-2])$/.test(v), "Use YYYY-MM, e.g. 2026-04");
const link = z
  .string()
  .refine((v) => isMissing(v) || /^https?:\/\//.test(v), "Must start with https://")
  .nullable()
  .optional();

// Objects are strict, so a typo such as "exlude" is an error instead of being ignored.

export const bulletSchema = z.strictObject({
  id,
  text: z.string(),
  tags,
  metrics: z.array(z.string()).default([]),
  /** Other wordings of the same fact. */
  variants: z.array(z.string()).default([]),
  exclude,
});

export const experienceSchema = z.strictObject({
  id,
  company: z.string().min(1, "Required"),
  title: z.string(),
  location: z.string().optional(),
  start: month.optional(),
  /** null = Present. */
  end: month.nullable().optional(),
  /** For me only. */
  note: z.string().optional(),
  bullets: z.array(bulletSchema),
  exclude,
});

export const projectSchema = z.strictObject({
  id,
  name: z.string().min(1, "Required"),
  stack: z.array(z.string()).default([]),
  /** null = there is no public repo, on purpose. */
  repo: link,
  demo: link,
  bullets: z.array(bulletSchema),
  exclude,
});

export const educationSchema = z.strictObject({
  id,
  school: z.string().min(1, "Required"),
  location: z.string().optional(),
  credential: z.string(),
  start: month.optional(),
  end: month.nullable().optional(),
  status: orTodo(z.enum(["completed", "expected"])).optional(),
  gpa: z.string().optional(),
  honours: z.array(z.string()).default([]),
  coursework: z.array(z.strictObject({ name: z.string().min(1, "Required"), tags, exclude })).default([]),
  exclude,
});

export const SKILL_LEVELS = ["strong", "working", "light"] as const;
export const skillSchema = z.strictObject({ name: z.string().min(1, "Required"), level: z.enum(SKILL_LEVELS), exclude });
const skills = z.array(skillSchema);
export const skillsSchema = z.strictObject({
  languages: skills,
  frameworks: skills,
  ai: skills,
  cloudDevops: skills,
  databasesTools: skills,
});
export const basicsSchema = z.strictObject({
  name: z.string().min(1, "Required"),
  preferredName: z.string().optional(),
  email: z.string(),
  phone: z.string(),
  location: z.string(),
  links: z.strictObject({ linkedin: link, github: link, portfolio: link }),
});
export const languageSchema = z.strictObject({ name: z.string().min(1, "Required"), level: z.string(), exclude });
export const summarySchema = z.strictObject({ id, tags, text: z.string(), exclude });
export const awardSchema = z.strictObject({ id, text: z.string(), exclude });

/** Keys starting with "_" are notes to myself, at any depth. */
function dropNotes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropNotes);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !key.startsWith("_"))
      .map(([key, child]) => [key, dropNotes(child)]),
  );
}

export const profileSchema = z.preprocess(
  dropNotes,
  z
    .strictObject({
      basics: basicsSchema,
      languages: z.array(languageSchema),
      summaries: z.array(summarySchema),
      education: z.array(educationSchema),
      experience: z.array(experienceSchema),
      projects: z.array(projectSchema),
      skills: skillsSchema,
      awards: z.array(awardSchema),
    })
    .superRefine((profile, ctx) => {
      const seen = new Map<string, string>();
      const checkId = (value: string, path: (string | number)[]) => {
        const first = seen.get(value);
        if (first) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "id"],
            message: `Duplicate id "${value}", already used at ${first}`,
          });
        } else {
          seen.set(value, z.core.toDotPath(path));
        }
      };

      for (const section of ["summaries", "education", "experience", "projects", "awards"] as const) {
        profile[section].forEach((item, i) => {
          checkId(item.id, [section, i]);
          if ("bullets" in item) {
            item.bullets.forEach((b, j) => checkId(b.id, [section, i, "bullets", j]));
          }
        });
      }

      for (const section of ["education", "experience"] as const) {
        profile[section].forEach((item, i) => {
          if (item.exclude) return;
          // A forgotten "end" must not be read as "Present".
          for (const key of ["start", "end"] as const) {
            if (item[key] === undefined) {
              ctx.addIssue({
                code: "custom",
                path: [section, i, key],
                message: key === "end" ? "Required. Use null for Present" : "Required",
              });
            }
          }
          if (!isMissing(item.start) && !isMissing(item.end) && item.end! < item.start!) {
            ctx.addIssue({ code: "custom", path: [section, i, "end"], message: "Is before the start" });
          }
        });
      }
    }),
);

const bilingual = z.strictObject({ en: z.string(), fr: z.string() });

export const bilingualSchema = bilingual;

export const answersSchema = z.preprocess(
  dropNotes,
  z.record(
    z.string(),
    z
      .strictObject({
        question: z.string().min(1, "Required"),
        /** When set, the answer has to be one of these. */
        options: z.array(bilingual).optional(),
        answer: bilingual,
      })
      .superRefine(({ options, answer }, ctx) => {
        if (!options) return;
        for (const lang of ["en", "fr"] as const) {
          if (!isMissing(answer[lang]) && !options.some((o) => o[lang] === answer[lang])) {
            ctx.addIssue({
              code: "custom",
              path: ["answer", lang],
              message: `Must be one of: ${options.map((o) => o[lang]).join(", ")}`,
            });
          }
        }
      }),
  ),
);

export const storySchema = z.strictObject({
  id,
  title: z.string(),
  tags,
  situation: z.string(),
  task: z.string(),
  action: z.string(),
  result: z.string(),
});

export const storiesSchema = z.preprocess(dropNotes, z.array(storySchema));

export type Profile = z.output<typeof profileSchema>;
export type Bullet = Profile["experience"][number]["bullets"][number];
export type Answers = z.output<typeof answersSchema>;
export type Stories = z.output<typeof storiesSchema>;
export type Story = Stories[number];
export type Answer = Answers[string];
export type Skills = Profile["skills"];
export type Experience = Profile["experience"][number];
export type Project = Profile["projects"][number];
export type Education = Profile["education"][number];
export type Summary = Profile["summaries"][number];
export type Award = Profile["awards"][number];
export type Basics = Profile["basics"];
export type Language = Profile["languages"][number];
