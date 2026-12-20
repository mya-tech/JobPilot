import { KnowledgeError, loadAnswers, loadFullProfile, loadStories } from "@jobpilot/core/knowledge/full";
import { findGaps, type Gap } from "@jobpilot/core/knowledge/gaps";
import type { Metadata } from "next";
import { Page } from "@/components/page";
import { ProfileView } from "./profile-view";

export const metadata: Metadata = { title: "Profile" };
// Read the files on every visit, so an edit shows up on refresh.
export const dynamic = "force-dynamic";

const GAP_GROUPS: { kind: Gap["kind"]; title: string; hint: string }[] = [
  { kind: "excluded-name", title: "Excluded names still mentioned", hint: "Reword these before applying anywhere." },
  { kind: "todo", title: "To fill in", hint: "Left out of resumes until they're filled in." },
  { kind: "repo", title: "Missing repo links", hint: "Use null in profile.json if there is no public repo." },
  { kind: "answer", title: "Empty answers", hint: "A form that asks one of these goes to the manual queue." },
  { kind: "story", title: "Unfilled stories", hint: "Used for “tell us about a time…” questions." },
];

/** One broken file shouldn't hide the others, so its error is shown instead. */
function tryLoad<T>(load: () => T): { data?: T; error?: string } {
  try {
    return { data: load() };
  } catch (error) {
    if (error instanceof KnowledgeError) return { error: error.message };
    throw error;
  }
}

export default function ProfilePage() {
  const profile = tryLoad(() => loadFullProfile());
  const answers = tryLoad(() => loadAnswers());
  const stories = tryLoad(() => loadStories());
  const errors = [profile.error, answers.error, stories.error].filter((e) => e !== undefined);
  const gaps = findGaps({ profile: profile.data, answers: answers.data, stories: stories.data });

  return (
    <Page title="Profile" description="The facts JobPilot can use about you. Edit them in the data folder.">
      <div className="space-y-5">
        {errors.map((error) => (
          <p
            key={error}
            role="alert"
            className="rounded-xl border border-destructive p-5 text-sm break-words whitespace-pre-wrap text-destructive"
          >
            {error}
          </p>
        ))}
        {gaps.length > 0 && <GapsPanel gaps={gaps} />}
        {profile.data && <ProfileView profile={profile.data} />}
      </div>
    </Page>
  );
}

function GapsPanel({ gaps }: { gaps: Gap[] }) {
  return (
    <section className="rounded-xl border p-5">
      <h2 className="text-base font-semibold">Gaps ({gaps.length})</h2>
      <div className="mt-3 divide-y">
        {GAP_GROUPS.map(({ kind, title, hint }) => {
          const items = gaps.filter((gap) => gap.kind === kind);
          if (items.length === 0) return null;
          return (
            <details key={kind} open={kind === "excluded-name" || kind === "todo"} className="py-3">
              <summary className="cursor-pointer text-sm font-medium">
                {title} <span className="text-muted-foreground">({items.length})</span>
              </summary>
              <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {items.map(({ text }) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}
