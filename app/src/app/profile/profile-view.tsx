import { type Bullet, isMissing, type Profile, SKILL_LEVELS } from "@jobpilot/core/knowledge/schema";
import { cn } from "cn";

const LEVEL_LABELS = { strong: "Strong", working: "Working", light: "Light" };

export function ProfileView({ profile }: { profile: Profile }) {
  const { basics } = profile;
  const skills = Object.values(profile.skills).flat();

  return (
    <>
      <Section title="Basics">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
          <Detail label="Name" value={basics.name} />
          <Detail label="Preferred name" value={basics.preferredName} />
          <Detail label="Email" value={basics.email} />
          <Detail label="Phone" value={basics.phone} />
          <Detail label="Location" value={basics.location} />
          <Detail label="LinkedIn" value={basics.links.linkedin} />
          <Detail label="GitHub" value={basics.links.github} />
          <Detail label="Portfolio" value={basics.links.portfolio} />
          <Detail
            label="Languages"
            value={profile.languages
              .filter((l) => !l.exclude)
              .map((l) => `${l.name} (${l.level})`)
              .join(", ")}
          />
        </dl>
      </Section>

      <Section title="Summaries">
        {profile.summaries.map((summary) => (
          <Item key={summary.id} exclude={summary.exclude}>
            <p className="text-sm">
              <Text value={summary.text} />
            </p>
            <Tags tags={summary.tags} />
          </Item>
        ))}
      </Section>

      <Section title="Experience">
        {profile.experience.map((job) => (
          <Item key={job.id} exclude={job.exclude} title={job.company}>
            {!job.exclude && (
              <>
                <p className="text-sm">
                  <Text value={job.title} />
                </p>
                <p className="text-sm text-muted-foreground">
                  <Dates start={job.start} end={job.end} /> · <Text value={job.location} />
                </p>
              </>
            )}
            {job.note && <p className="text-sm text-muted-foreground">Private note: {job.note}</p>}
            <Bullets bullets={job.bullets} />
          </Item>
        ))}
      </Section>

      <Section title="Projects">
        {profile.projects.map((project) => (
          <Item key={project.id} exclude={project.exclude} title={project.name}>
            <p className="text-sm text-muted-foreground">{project.stack.join(", ")}</p>
            <p className="text-sm break-words text-muted-foreground">
              Repo: {project.repo === null ? "none" : <Text value={project.repo} />}
              {project.demo && (
                <>
                  {" "}
                  · Demo: <Text value={project.demo} />
                </>
              )}
            </p>
            <Bullets bullets={project.bullets} />
          </Item>
        ))}
      </Section>

      <Section title="Skills">
        {SKILL_LEVELS.map((level) => (
          <div key={level}>
            <h3 className="text-sm font-medium">{LEVEL_LABELS[level]}</h3>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {skills
                .filter((skill) => skill.level === level)
                .map((skill) => (
                  <li
                    key={skill.name}
                    className={cn("rounded-full border px-2.5 py-0.5 text-sm", skill.exclude && "text-muted-foreground")}
                  >
                    {skill.name} {skill.exclude && <ExcludedBadge />}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title="Education">
        {profile.education.map((school) => (
          <Item key={school.id} exclude={school.exclude} title={school.school}>
            <p className="text-sm">
              <Text value={school.credential} />
            </p>
            {!school.exclude && (
              <p className="text-sm text-muted-foreground">
                <Dates start={school.start} end={school.end} /> · Status: <Text value={school.status} />
                {school.gpa && ` · GPA ${school.gpa}`}
              </p>
            )}
            {school.honours.length > 0 && <p className="text-sm">{school.honours.join(", ")}</p>}
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {school.coursework.map((course) => (
                <li key={course.name} className={cn(course.exclude && "text-muted-foreground")}>
                  {course.name} {course.exclude && <ExcludedBadge />}
                </li>
              ))}
            </ul>
          </Item>
        ))}
      </Section>

      <Section title="Awards">
        {profile.awards.map((award) => (
          <Item key={award.id} exclude={award.exclude}>
            <p className="text-sm">
              <Text value={award.text} />
            </p>
          </Item>
        ))}
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-4 space-y-6">{children}</div>
    </section>
  );
}

function Item({
  title,
  exclude,
  children,
}: {
  title?: string;
  exclude: boolean;
  children: React.ReactNode;
}) {
  return (
    <article className={cn(exclude && "text-muted-foreground")}>
      {(title || exclude) && (
        <h3 className="font-medium">
          {title} {exclude && <ExcludedBadge />}
        </h3>
      )}
      {children}
    </article>
  );
}

function Bullets({ bullets }: { bullets: Bullet[] }) {
  if (bullets.length === 0) return null;
  return (
    <ul className="mt-2 list-disc space-y-3 pl-5 text-sm">
      {bullets.map((bullet) => (
        <li key={bullet.id} className={cn(bullet.exclude && "text-muted-foreground")}>
          <Text value={bullet.text} /> {bullet.exclude && <ExcludedBadge />}
          {bullet.variants.map((variant) => (
            <p key={variant} className="text-muted-foreground">
              Other wording: {variant}
            </p>
          ))}
          <Tags tags={bullet.tags} />
        </li>
      ))}
    </ul>
  );
}

function Tags({ tags }: { tags: string[] }) {
  return (
    <ul aria-label="Tags" className="mt-1.5 flex flex-wrap gap-1">
      {tags.map((tag) => (
        <li key={tag} className="rounded-full bg-muted px-2 text-xs leading-5 text-muted-foreground">
          {tag}
        </li>
      ))}
    </ul>
  );
}

function ExcludedBadge() {
  return (
    <span className="ml-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground">
      Excluded
    </span>
  );
}

/** The value, or a warning when it still has to be filled in. */
function Text({ value }: { value: string | null | undefined }) {
  if (!isMissing(value)) return value;
  return (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      To fill in
    </span>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{value === null || value === undefined ? "None" : <Text value={value} />}</dd>
    </div>
  );
}

const monthFormat = new Intl.DateTimeFormat("en-CA", { month: "short", year: "numeric", timeZone: "UTC" });

function Month({ value }: { value: string | undefined }) {
  return isMissing(value) ? <Text value={value} /> : monthFormat.format(new Date(`${value}-01T00:00:00Z`));
}

function Dates({ start, end }: { start: string | undefined; end: string | null | undefined }) {
  return (
    <>
      <Month value={start} /> – {end === null ? "Present" : <Month value={end} />}
    </>
  );
}
