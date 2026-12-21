import { getText, HttpError, type HttpOptions, USER_AGENT } from "./http";

interface Rule {
  allow: boolean;
  pattern: string;
}

/** The rules robots.txt gives JobPilot: its own group, or else the one for every robot. */
export function parseRobots(text: string, agent = USER_AGENT): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [, key = "", value = ""] = /^([\w-]+)\s*:\s*(.*)$/.exec(line) ?? [];
    const field = key.toLowerCase();
    if (field === "user-agent") {
      // Several user-agent lines in a row share the rules that follow.
      if (!current || current.rules.length > 0) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
    } else if (current && (field === "allow" || field === "disallow")) {
      // An empty Disallow allows everything.
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
    }
  }
  const name = agent.toLowerCase();
  const own = groups.filter((g) => g.agents.some((a) => a !== "*" && name.includes(a)));
  return (own.length > 0 ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}

const toRegExp = (pattern: string) =>
  new RegExp(
    `^${pattern
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replaceAll("*", ".*")
      .replace(/\\\$$/, "$")}`,
  );

/** The longest matching rule decides, and Allow wins a tie. */
export function isPathAllowed(rules: Rule[], path: string): boolean {
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!toRegExp(rule.pattern).test(path)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    )
      best = rule;
  }
  return best?.allow ?? true;
}

const cache = new Map<string, { rules: Rule[] | "blocked"; at: number }>();
const CACHE_MS = 60 * 60_000;

/**
 * Whether robots.txt lets JobPilot read this page. No robots.txt (4xx) means yes;
 * a server error or no answer means no, to be safe.
 */
export async function isAllowedByRobots(url: string, http: HttpOptions = {}): Promise<boolean> {
  const { origin, pathname, search } = new URL(url);
  let entry = cache.get(origin);
  if (!entry || Date.now() - entry.at > CACHE_MS) {
    let rules: Rule[] | "blocked";
    try {
      rules = parseRobots(await getText(`${origin}/robots.txt`, { ...http, retry: false }));
    } catch (error) {
      rules = error instanceof HttpError && error.status >= 400 && error.status < 500 ? [] : "blocked";
    }
    entry = { rules, at: Date.now() };
    // Tests pass their own fetch, so their answers aren't kept.
    if (!http.fetchFn) cache.set(origin, entry);
  }
  return entry.rules !== "blocked" && isPathAllowed(entry.rules, pathname + search);
}
