import { type Answers, isMissing, type Profile, type Stories } from "./schema";
import { toUsableProfile } from "./usable";

export interface Gap {
  kind: "excluded-name" | "todo" | "repo" | "answer" | "story";
  text: string;
}

/** Every filled-in field with the name of the item it belongs to. */
function* walk(value: unknown, trail: string[] = []): Generator<{ trail: string[]; value: string }> {
  if (typeof value === "string") {
    yield { trail, value };
  } else if (Array.isArray(value)) {
    for (const [i, child] of value.entries()) {
      const label = [child?.company, child?.name, child?.school, child?.title, child?.id].find(
        (name) => !isMissing(name),
      );
      yield* walk(child, [...trail, label ?? `#${i + 1}`]);
    }
  } else if (typeof value === "object" && value !== null) {
    if ("exclude" in value && value.exclude) return;
    for (const [key, child] of Object.entries(value)) yield* walk(child, [...trail, key]);
  }
}

const simplify = (text: string) =>
  ` ${text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** Where the name of an excluded item still shows up in something an employer could read. */
function findExcludedNames(profile: Profile, answers: Answers, stories: Stories): Gap[] {
  const names = [
    ...profile.experience.filter((e) => e.exclude).map((e) => e.company),
    ...profile.projects.filter((p) => p.exclude).map((p) => p.name),
    ...profile.education.filter((e) => e.exclude).map((e) => e.school),
  ].filter((name) => !isMissing(name) && simplify(name).trim() !== "");

  return [...walk({ profile: toUsableProfile(profile), answers, stories })].flatMap(({ trail, value }) =>
    names
      .filter((name) => simplify(value).includes(simplify(name)))
      .map((name) => ({ kind: "excluded-name" as const, text: `"${name}" appears in ${trail.join(" › ")}` })),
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
    for (const { trail, value } of walk(profile)) {
      const field = trail.at(-1);
      if (isMissing(value) && field !== "repo" && field !== "note") {
        gaps.push({ kind: "todo", text: trail.join(" › ") });
      }
    }
    for (const project of profile.projects) {
      // null means "no public repo", so it isn't a gap.
      if (!project.exclude && project.repo !== null && isMissing(project.repo)) {
        gaps.push({ kind: "repo", text: project.name });
      }
    }
  }

  for (const { question, answer } of Object.values(answers)) {
    const missing = [isMissing(answer.en) && "English", isMissing(answer.fr) && "French"].filter(Boolean);
    if (missing.length > 0) {
      gaps.push({ kind: "answer", text: `${question} (${missing.join(" and ")})` });
    }
  }

  for (const [i, story] of stories.entries()) {
    const missing = (["title", "situation", "task", "action", "result"] as const).filter((key) =>
      isMissing(story[key]),
    );
    if (missing.length > 0) {
      const name = isMissing(story.title) ? `Story ${i + 1}` : story.title;
      gaps.push({ kind: "story", text: `${name}: ${missing.join(", ")}` });
    }
  }

  return gaps;
}
