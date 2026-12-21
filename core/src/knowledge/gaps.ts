import { hasPhrase, normalizeText } from "../text";
import { type Answers, isMissing, type Profile, type Stories } from "./schema";
import { toUsableProfile } from "./usable";

export interface Gap {
  kind: "excluded-name" | "todo" | "repo" | "answer" | "story";
  text: string;
  /** The field to open on the Profile page, e.g. "experience/exp-acme". */
  target: string | null;
}

interface Field {
  /** Readable names, e.g. Acme Inc. › bullets › acme-1. */
  trail: string[];
  /** Keys and ids, e.g. experience, exp-acme, bullets, acme-1, text. */
  keys: string[];
  value: string;
}

/** Every filled-in field with the name of the item it belongs to. */
function* walk(value: unknown, trail: string[] = [], keys: string[] = []): Generator<Field> {
  if (typeof value === "string") {
    yield { trail, keys, value };
  } else if (Array.isArray(value)) {
    for (const [i, child] of value.entries()) {
      const label = [child?.company, child?.name, child?.school, child?.title, child?.id].find(
        (name) => !isMissing(name),
      );
      const key = typeof child?.id === "string" ? child.id : String(i);
      yield* walk(child, [...trail, label ?? `#${i + 1}`], [...keys, key]);
    }
  } else if (typeof value === "object" && value !== null) {
    if ("exclude" in value && value.exclude) return;
    for (const [key, child] of Object.entries(value)) yield* walk(child, [...trail, key], [...keys, key]);
  }
}

/** The Profile page row that edits this field. Matches the row ids there. */
export function getGapTarget(keys: string[]): string | null {
  const [section, first, second] = keys;
  switch (section) {
    case undefined:
      return null;
    case "basics":
      return `basics/${first === "links" ? second : first}`;
    case "languages":
      return "languages";
    case "skills":
      return first ? `skills/${first}` : "skills";
    default:
      return first ? `${section}/${first}` : section;
  }
}

/** Where the name of an excluded item still shows up in something an employer could read. */
function findExcludedNames(profile: Profile, answers: Answers, stories: Stories): Gap[] {
  const names = [
    ...profile.experience.filter((e) => e.exclude).map((e) => e.company),
    ...profile.projects.filter((p) => p.exclude).map((p) => p.name),
    ...profile.education.filter((e) => e.exclude).map((e) => e.school),
  ].filter((name) => !isMissing(name));

  return [...walk({ profile: toUsableProfile(profile), answers, stories })].flatMap(({ trail, keys, value }) =>
    names
      .filter((name) => hasPhrase(normalizeText(value), normalizeText(name)))
      .map((name) => ({
        kind: "excluded-name" as const,
        text: `"${name}" appears in ${trail.join(" › ")}`,
        target: getGapTarget(keys[0] === "profile" ? keys.slice(1) : keys),
      })),
  );
}

export function findGaps({
  profile,
  answers = {},
  stories = [],
}: {
  profile?: Profile;
  answers?: Answers;
  stories?: Stories;
}): Gap[] {
  const gaps: Gap[] = [];

  if (profile) {
    gaps.push(...findExcludedNames(profile, answers, stories));
    for (const { trail, keys, value } of walk(profile)) {
      const field = trail.at(-1);
      if (isMissing(value) && field !== "repo" && field !== "note") {
        gaps.push({ kind: "todo", text: trail.join(" › "), target: getGapTarget(keys) });
      }
    }
    for (const project of profile.projects) {
      // null means "no public repo", so it isn't a gap.
      if (!project.exclude && project.repo !== null && isMissing(project.repo)) {
        gaps.push({ kind: "repo", text: project.name, target: `projects/${project.id}` });
      }
    }
  }

  for (const [key, { question, answer }] of Object.entries(answers)) {
    const missing = [isMissing(answer.en) && "English", isMissing(answer.fr) && "French"].filter(Boolean);
    if (missing.length > 0) {
      gaps.push({ kind: "answer", text: `${question} (${missing.join(" and ")})`, target: `answers/${key}` });
    }
  }

  for (const [i, story] of stories.entries()) {
    const missing = (["title", "situation", "task", "action", "result"] as const).filter((key) =>
      isMissing(story[key]),
    );
    if (missing.length > 0) {
      const name = isMissing(story.title) ? `Story ${i + 1}` : story.title;
      gaps.push({ kind: "story", text: `${name}: ${missing.join(", ")}`, target: `stories/${story.id}` });
    }
  }

  return gaps;
}
