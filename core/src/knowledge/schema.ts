import { z } from "zod";

/**
 * A field I haven't filled in yet. Valid in the files, but never sent to an employer.
 * Uppercase only, so a project called "Todo app" isn't mistaken for one.
 */
export const isMissing = (value: string | null | undefined) =>
  value == null || value.trim() === "" || /^TODO\b/.test(value.trim());

const orTodo = <T extends z.ZodType>(schema: T) =>
  z.union([schema, z.string().refine(isMissing)]);

const id = z.string().min(1);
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

const bullet = z.strictObject({
  id,
  text: z.string(),
  tags,
  metrics: z.array(z.string()).default([]),
  /** Other wordings of the same fact. */
  variants: z.array(z.string()).default([]),
  exclude,
});

const experience = z.strictObject({
  id,
  company: z.string().min(1),
  title: z.string(),
  location: z.string().optional(),
  start: month.optional(),
  /** null = Present. */
  end: month.nullable().optional(),
  /** For me only. */
  note: z.string().optional(),
  bullets: z.array(bullet),
  exclude,
});

const project = z.strictObject({
  id,
  name: z.string().min(1),
  stack: z.array(z.string()).default([]),
  /** null = there is no public repo, on purpose. */
  repo: link,
  demo: link,
  bullets: z.array(bullet),
  exclude,
});

const education = z.strictObject({
  id,
  school: z.string().min(1),
  location: z.string().optional(),
  credential: z.string(),
  start: month.optional(),
  end: month.nullable().optional(),
  status: orTodo(z.enum(["completed", "expected"])).optional(),
  gpa: z.string().optional(),
  honours: z.array(z.string()).default([]),
  coursework: z.array(z.strictObject({ name: z.string().min(1), tags, exclude })).default([]),
  exclude,
});

export const SKILL_LEVELS = ["strong", "working", "light"] as const;
const skills = z.array(
  z.strictObject({ name: z.string().min(1), level: z.enum(SKILL_LEVELS), exclude }),
);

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
      basics: z.strictObject({
        name: z.string().min(1),
        preferredName: z.string().optional(),
        email: z.string(),
        phone: z.string(),
        location: z.string(),
        links: z.strictObject({ linkedin: link, github: link, portfolio: link }),
      }),
      languages: z.array(z.strictObject({ name: z.string().min(1), level: z.string(), exclude })),
      summaries: z.array(z.strictObject({ id, tags, text: z.string(), exclude })),
      education: z.array(education),
      experience: z.array(experience),
      projects: z.array(project),
      skills: z.strictObject({
        languages: skills,
        frameworks: skills,
        ai: skills,
        cloudDevops: skills,
        databasesTools: skills,
      }),
      awards: z.array(z.strictObject({ id, text: z.string(), exclude })),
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

export const answersSchema = z.preprocess(
  dropNotes,
  z.record(
    z.string(),
    z
      .strictObject({
        question: z.string().min(1),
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

export const storiesSchema = z.preprocess(
  dropNotes,
  z.array(
    z.strictObject({
      id,
      title: z.string(),
      tags,
      situation: z.string(),
      task: z.string(),
      action: z.string(),
      result: z.string(),
    }),
  ),
);

export type Profile = z.output<typeof profileSchema>;
export type Bullet = Profile["experience"][number]["bullets"][number];
export type Answers = z.output<typeof answersSchema>;
export type Stories = z.output<typeof storiesSchema>;
