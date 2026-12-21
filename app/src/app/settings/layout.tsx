import { getRunProgress } from "@jobpilot/core/runs";
import { getDb } from "@jobpilot/core/db";
import { ProfileChangedProvider } from "./_profile/fields";
import { RescoreBar } from "./_profile/rescore";
import { getProfileDefault, loadKnowledge, SETTINGS_DEFAULT } from "./_shell/render";
import { type NavCounts, SettingsShell } from "./_shell/shell";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { gaps } = loadKnowledge();
  const emptyAnswers = gaps.filter((gap) => gap.kind === "answer").length;
  const counts: NavCounts = {};
  if (gaps.length > 0) counts["profile/gaps"] = String(gaps.length);
  if (emptyAnswers > 0) counts["profile/answers"] = `${emptyAnswers} empty`;

  return (
    // Around every page, so a profile change offers a re-score whichever page it was made on.
    <ProfileChangedProvider>
      <SettingsShell counts={counts} defaults={{ profile: getProfileDefault(gaps), settings: SETTINGS_DEFAULT }}>
        {children}
        <div className="mx-auto max-w-3xl">
          <RescoreBar initial={getRunProgress(getDb(), "score")} />
        </div>
      </SettingsShell>
    </ProfileChangedProvider>
  );
}
