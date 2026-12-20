import { getKnowledgeDir, loadFullProfile } from "./load";
import { type Bullet, isMissing, type Profile } from "./schema";

const known = <T extends string>(value: T | null | undefined) =>
  isMissing(value) ? undefined : (value as T);
const knownOnly = (values: string[]) => values.filter((value) => !isMissing(value));

/** Items that aren't excluded and have all the fields they can't do without. */
const usableItems = <T extends { exclude: boolean }>(items: T[], ...required: (keyof T)[]) =>
  items.filter(
    (item) => !item.exclude && required.every((key) => !isMissing(item[key] as string | undefined)),
  );

const usableBullets = (bullets: Bullet[]) =>
  usableItems(bullets, "text").map(({ id, text, tags, metrics, variants }) => ({
    id,
    text,
    tags,
    metrics: knownOnly(metrics),
    variants: knownOnly(variants),
  }));

/**
 * Fields are listed one by one on purpose: a new internal field, like "note",
 * stays private until it is added here.
 */
export function toUsableProfile(profile: Profile) {
  const { basics } = profile;
  const usableSkills = (group: keyof Profile["skills"]) =>
    usableItems(profile.skills[group], "name").map(({ name, level }) => ({ name, level }));

  return {
    basics: {
      name: known(basics.name),
      preferredName: known(basics.preferredName),
      email: known(basics.email),
      phone: known(basics.phone),
      location: known(basics.location),
      links: {
        linkedin: known(basics.links.linkedin),
        github: known(basics.links.github),
        portfolio: known(basics.links.portfolio),
      },
    },
    languages: usableItems(profile.languages, "name", "level").map(({ name, level }) => ({ name, level })),
    summaries: usableItems(profile.summaries, "text").map(({ id, tags, text }) => ({ id, tags, text })),
    education: usableItems(profile.education, "school", "credential", "start").map((e) => ({
      id: e.id,
      school: e.school,
      location: known(e.location),
      credential: e.credential,
      start: known(e.start),
      /** null = Present, undefined = not filled in yet. */
      end: e.end === null ? null : known(e.end),
      status: known(e.status),
      gpa: known(e.gpa),
      honours: knownOnly(e.honours),
      coursework: usableItems(e.coursework, "name").map(({ name, tags }) => ({ name, tags })),
    })),
    experience: usableItems(profile.experience, "company", "title", "start").map((e) => ({
      id: e.id,
      company: e.company,
      title: e.title,
      location: known(e.location),
      start: known(e.start),
      /** null = Present, undefined = not filled in yet. */
      end: e.end === null ? null : known(e.end),
      bullets: usableBullets(e.bullets),
    })),
    projects: usableItems(profile.projects, "name").map((p) => ({
      id: p.id,
      name: p.name,
      stack: knownOnly(p.stack),
      repo: known(p.repo),
      demo: known(p.demo),
      bullets: usableBullets(p.bullets),
    })),
    skills: {
      languages: usableSkills("languages"),
      frameworks: usableSkills("frameworks"),
      ai: usableSkills("ai"),
      cloudDevops: usableSkills("cloudDevops"),
      databasesTools: usableSkills("databasesTools"),
    },
    awards: usableItems(profile.awards, "text").map(({ id, text }) => ({ id, text })),
  };
}

export type UsableProfile = ReturnType<typeof toUsableProfile>;

/** The only way to read my profile for a resume, cover letter, answer or email. */
export const getUsableProfile = (dir = getKnowledgeDir()): UsableProfile =>
  toUsableProfile(loadFullProfile(dir));
