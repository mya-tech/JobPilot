"use client";

import type { ListSection } from "@jobpilot/core/knowledge/edit";
import {
  type Award,
  type Bullet,
  type Education,
  type Experience,
  isMissing,
  type Project,
  type Summary,
} from "@jobpilot/core/knowledge/schema";
import { cn } from "@/lib/utils";
import { Trash2Icon as TrashIcon } from "lucide-react";
import { useState } from "react";
import { Rows } from "@/components/rows";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { deleteItem, moveItem, saveItem } from "./actions";
import {
  AddButton,
  Dates,
  EditableRow,
  EditorFooter,
  EditorForm,
  ExcludeField,
  IconButton,
  ListField,
  MonthField,
  MoveButtons,
  SavedMoveButtons,
  TagsField,
  TextField,
  ToFill,
  useSave,
  Value,
} from "./fields";

type Item = { id: string; exclude: boolean };
/** A new item has no id yet: the server gives it one. */
type Draft<T extends Item> = Omit<T, "id"> & { id?: string };

interface EditorProps<T extends Item> {
  item: Draft<T>;
  close: () => void;
}

/** A list of items with rows, move buttons, and an Add button. */
function ItemSection<T extends Item>({
  section,
  title,
  items,
  addLabel,
  noun,
  label,
  value,
  blank,
  Editor,
}: {
  section: ListSection;
  /** Only when the page has more than one list. */
  title?: string;
  items: T[];
  addLabel: string;
  /** For buttons, e.g. "experience". */
  noun: (item: T) => string;
  label: (item: T) => React.ReactNode;
  value?: (item: T) => React.ReactNode;
  blank: () => Draft<T>;
  Editor: (props: EditorProps<T>) => React.ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const close = () => setAdding(false);
  const draft = blank();

  return (
    <Rows title={title} actions={<AddButton onClick={() => setAdding(true)}>{addLabel}</AddButton>}>
      {items.length === 0 && !adding && <p className="py-4 text-small text-muted-foreground">Nothing yet.</p>}
      {items.map((item, index) => (
        <EditableRow
          key={item.id}
          target={`${section}/${item.id}`}
          label={label(item)}
          value={value?.(item)}
          excluded={item.exclude}
          name={noun(item)}
          actions={
            <SavedMoveButtons
              name={noun(item)}
              index={index}
              count={items.length}
              move={(by) => moveItem(section, item.id, by)}
            />
          }
          editor={(closeRow) => <Editor item={item} close={closeRow} />}
        />
      ))}
      {adding && (
        <div className="py-4">
          <div className="rounded-2xl border p-4 sm:p-5">
            <h3 className="mb-4 font-medium">{addLabel}</h3>
            <Editor item={draft} close={close} />
          </div>
        </div>
      )}
    </Rows>
  );
}

/** Draft state, Save and Delete for one item. */
function useItemEditor<T extends Item>(section: ListSection, item: Draft<T>, close: () => void, toInput = (draft: Draft<T>): unknown => draft) {
  const [draft, setDraft] = useState(item);
  const save = useSave();
  const set = (change: Partial<Draft<T>>) => setDraft((old) => ({ ...old, ...change }));
  const submit = () => save.run(() => saveItem(section, toInput(draft)), close);
  const remove = item.id ? () => save.run(() => deleteItem(section, item.id), close) : undefined;
  return { draft, set, submit, remove, ...save };
}

const bullets = (count: number) => `${count} ${count === 1 ? "bullet" : "bullets"}`;
const firstLine = (text: string, length = 140) => (text.length > length ? `${text.slice(0, length).trimEnd()}…` : text);

// --- Summaries and awards ---

export function SummariesSection({ summaries }: { summaries: Summary[] }) {
  return (
    <ItemSection
      section="summaries"
      items={summaries}
      addLabel="Add summary"
      noun={() => "summary"}
      label={(s) => (s.tags.length > 0 ? s.tags.join(", ") : "Summary")}
      value={(s) => (isMissing(s.text) ? <ToFill /> : firstLine(s.text))}
      blank={() => ({ text: "", tags: [], exclude: false })}
      Editor={SummaryEditor}
    />
  );
}

function SummaryEditor({ item, close }: EditorProps<Summary>) {
  const { draft, set, submit, remove, pending, errorAt, formError } = useItemEditor("summaries", item, close);
  return (
    <EditorForm onSubmit={submit}>
      <TextField label="Text" multiline rows={4} required autoFocus value={draft.text} onChange={(text) => set({ text })} error={errorAt("text")} />
      <TagsField label="Tags" value={draft.tags} onChange={(tags) => set({ tags })} hint="The kind of job it fits, e.g. fullstack, ai. Separate with commas." />
      <ExcludeField value={draft.exclude} onChange={(exclude) => set({ exclude })} what="this summary" />
      <EditorFooter pending={pending} error={formError} onCancel={close} onDelete={remove} deleteLabel="this summary" />
    </EditorForm>
  );
}

export function AwardsSection({ awards }: { awards: Award[] }) {
  return (
    <ItemSection
      section="awards"
      title="Awards"
      items={awards}
      addLabel="Add award"
      noun={() => "award"}
      label={(a) => <Value value={a.text} />}
      blank={() => ({ text: "", exclude: false })}
      Editor={AwardEditor}
    />
  );
}

function AwardEditor({ item, close }: EditorProps<Award>) {
  const { draft, set, submit, remove, pending, errorAt, formError } = useItemEditor("awards", item, close);
  return (
    <EditorForm onSubmit={submit}>
      <TextField label="Award" required autoFocus value={draft.text} onChange={(text) => set({ text })} error={errorAt("text")} />
      <ExcludeField value={draft.exclude} onChange={(exclude) => set({ exclude })} what="this award" />
      <EditorFooter pending={pending} error={formError} onCancel={close} onDelete={remove} deleteLabel="this award" />
    </EditorForm>
  );
}

// --- Bullets ---

/** `key` only lives in the browser: a new bullet has no id until it's saved. */
type DraftBullet = Omit<Bullet, "id"> & { id?: string; key: string };

let nextKey = 0;
const toDraftBullets = (bullets: Bullet[]): DraftBullet[] => bullets.map((b) => ({ ...b, key: b.id }));
const toBullets = (bullets: DraftBullet[]) =>
  bullets.map(({ id, text, tags, metrics, variants, exclude }) => ({ id, text, tags, metrics, variants, exclude }));

function BulletsField({
  value,
  onChange,
  errorAt,
}: {
  value: DraftBullet[];
  onChange: (value: DraftBullet[]) => void;
  errorAt: (path: string) => string | undefined;
}) {
  const set = (i: number, change: Partial<DraftBullet>) => onChange(value.map((b, j) => (j === i ? { ...b, ...change } : b)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1.5 text-small text-muted-foreground">Bullets</legend>
      {value.map((bullet, i) => (
        <div key={bullet.key} className={cn("space-y-3 rounded-2xl border p-4", bullet.exclude && "bg-secondary/40")}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-small text-muted-foreground">
              {bullet.id ?? "New bullet"}
              {bullet.exclude && " · Excluded"}
            </span>
            <div className="-mr-2 flex items-center">
              <MoveButtons name={`bullet ${i + 1}`} index={i} count={value.length} onMove={(by) => move(i, by)} />
              <IconButton label={`Remove bullet ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <TrashIcon />
              </IconButton>
            </div>
          </div>
          {errorAt(`bullets.${i}`) && <p className="text-small text-destructive">{errorAt(`bullets.${i}`)}</p>}
          <TextField label="Text" multiline rows={3} required value={bullet.text} onChange={(text) => set(i, { text })} />
          <TagsField label="Tags" value={bullet.tags} onChange={(tags) => set(i, { tags })} />
          <ListField
            label="Metrics"
            hint="The numbers in the text, exactly as written. The AI may not change them."
            addLabel="Add metric"
            value={bullet.metrics}
            onChange={(metrics) => set(i, { metrics })}
          />
          <ListField
            label="Other wordings"
            hint="The same fact, said differently. Never a new fact."
            addLabel="Add wording"
            multiline
            value={bullet.variants}
            onChange={(variants) => set(i, { variants })}
          />
          <label className="flex items-center gap-2 text-small">
            <Switch checked={bullet.exclude} onCheckedChange={(exclude) => set(i, { exclude })} /> Excluded
          </label>
        </div>
      ))}
      <AddButton
        onClick={() =>
          onChange([...value, { key: `new-${nextKey++}`, text: "", tags: [], metrics: [], variants: [], exclude: false }])
        }
      >
        Add bullet
      </AddButton>
    </fieldset>
  );
}

// --- Experience ---

type ExperienceDraft = Draft<Experience>;

export function ExperienceSection({ experience }: { experience: Experience[] }) {
  return (
    <ItemSection
      section="experience"
      items={experience}
      addLabel="Add experience"
      noun={(e) => e.company}
      label={(e) => e.company}
      value={(e) => (
        <>
          <Value value={e.title} /> · <Dates start={e.start} end={e.end} /> · {bullets(e.bullets.length)}
        </>
      )}
      blank={() => ({ company: "", title: "", location: "", start: "", end: null, bullets: [], exclude: false })}
      Editor={ExperienceEditor}
    />
  );
}

function ExperienceEditor({ item, close }: EditorProps<Experience>) {
  const [bullets, setBullets] = useState(() => toDraftBullets(item.bullets));
  const { draft, set, submit, remove, pending, errorAt, formError } = useItemEditor("experience", item, close, (d: ExperienceDraft) => ({
    ...d,
    bullets: toBullets(bullets),
  }));
  return (
    <EditorForm onSubmit={submit}>
      <TextField label="Company" required autoFocus value={draft.company} onChange={(company) => set({ company })} error={errorAt("company")} />
      <TextField label="Title" required value={draft.title} onChange={(title) => set({ title })} error={errorAt("title")} />
      <TextField label="Location" required value={draft.location} onChange={(location) => set({ location })} error={errorAt("location")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <MonthField label="Start" value={draft.start} onChange={(start) => set({ start: start ?? "" })} error={errorAt("start")} />
        <MonthField label="End" present value={draft.end} onChange={(end) => set({ end })} error={errorAt("end")} />
      </div>
      <TextField
        label="Private note"
        multiline
        rows={2}
        hint="For you only. Never sent anywhere."
        value={draft.note}
        onChange={(note) => set({ note: note === "" ? undefined : note })}
      />
      <ExcludeField value={draft.exclude} onChange={(exclude) => set({ exclude })} what="this job, its bullets, or its name" />
      <BulletsField value={bullets} onChange={setBullets} errorAt={errorAt} />
      <EditorFooter pending={pending} error={formError} onCancel={close} onDelete={remove} deleteLabel={draft.company || "this job"} />
    </EditorForm>
  );
}

// --- Projects ---

export function ProjectsSection({ projects }: { projects: Project[] }) {
  return (
    <ItemSection
      section="projects"
      items={projects}
      addLabel="Add project"
      noun={(p) => p.name}
      label={(p) => p.name}
      value={(p) => (
        <>
          {p.stack.length > 0 ? p.stack.join(", ") : <ToFill />} · {bullets(p.bullets.length)}
          {p.repo !== null && isMissing(p.repo) && !p.exclude && <> · Repo <ToFill /></>}
        </>
      )}
      blank={() => ({ name: "", stack: [], repo: "", demo: null, bullets: [], exclude: false })}
      Editor={ProjectEditor}
    />
  );
}

function ProjectEditor({ item, close }: EditorProps<Project>) {
  const [bullets, setBullets] = useState(() => toDraftBullets(item.bullets));
  const { draft, set, submit, remove, pending, errorAt, formError } = useItemEditor("projects", item, close, (d: Draft<Project>) => ({
    ...d,
    bullets: toBullets(bullets),
  }));
  const noRepo = draft.repo === null;
  return (
    <EditorForm onSubmit={submit}>
      <TextField label="Name" required autoFocus value={draft.name} onChange={(name) => set({ name })} error={errorAt("name")} />
      <TagsField label="Stack" value={draft.stack} onChange={(stack) => set({ stack })} hint="Languages and tools, e.g. Next.js, SQLite. Separate with commas." />
      <div className="space-y-2">
        {!noRepo && (
          <TextField label="Repo" type="url" required placeholder="https://github.com/…" value={draft.repo} onChange={(repo) => set({ repo })} error={errorAt("repo")} />
        )}
        <label className="flex items-center gap-2 text-small">
          <Switch checked={noRepo} onCheckedChange={(on) => set({ repo: on ? null : "" })} /> No public repo
        </label>
      </div>
      <TextField
        label="Demo"
        type="url"
        hint="Optional."
        placeholder="https://…"
        value={draft.demo}
        onChange={(demo) => set({ demo: demo.trim() === "" ? null : demo })}
        error={errorAt("demo")}
      />
      <ExcludeField value={draft.exclude} onChange={(exclude) => set({ exclude })} what="this project, its bullets, or its name" />
      <BulletsField value={bullets} onChange={setBullets} errorAt={errorAt} />
      <EditorFooter pending={pending} error={formError} onCancel={close} onDelete={remove} deleteLabel={draft.name || "this project"} />
    </EditorForm>
  );
}

// --- Education ---

const STATUS_LABELS = { completed: "Completed", expected: "Expected" } as const;

export function EducationSection({ education }: { education: Education[] }) {
  return (
    <ItemSection
      section="education"
      items={education}
      addLabel="Add education"
      noun={(e) => e.school}
      label={(e) => e.school}
      value={(e) => (
        <>
          <Value value={e.credential} /> · <Dates start={e.start} end={e.end} /> ·{" "}
          {e.status === "completed" || e.status === "expected" ? STATUS_LABELS[e.status] : <ToFill />}
        </>
      )}
      blank={() => ({ school: "", credential: "", start: "", end: "", status: "", honours: [], coursework: [], exclude: false })}
      Editor={EducationEditor}
    />
  );
}

function EducationEditor({ item, close }: EditorProps<Education>) {
  const { draft, set, submit, remove, pending, errorAt, formError } = useItemEditor("education", item, close);
  const status = draft.status === "completed" || draft.status === "expected" ? draft.status : "";
  const setCourse = (i: number, change: Partial<Education["coursework"][number]>) =>
    set({ coursework: draft.coursework.map((c, j) => (j === i ? { ...c, ...change } : c)) });

  return (
    <EditorForm onSubmit={submit}>
      <TextField label="School" required autoFocus value={draft.school} onChange={(school) => set({ school })} error={errorAt("school")} />
      <TextField label="Credential" required value={draft.credential} onChange={(credential) => set({ credential })} error={errorAt("credential")} />
      <TextField label="Location" value={draft.location} onChange={(location) => set({ location })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <MonthField label="Start" value={draft.start} onChange={(start) => set({ start: start ?? "" })} error={errorAt("start")} />
        <MonthField label="End" value={draft.end} onChange={(end) => set({ end })} error={errorAt("end")} />
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <label htmlFor="education-status" className="text-small text-muted-foreground">
            Status
          </label>
          {status === "" && <ToFill />}
        </div>
        <Select
          id="education-status"
          value={status}
          aria-invalid={errorAt("status") ? true : undefined}
          onChange={(e) => set({ status: e.target.value || (isMissing(draft.status) ? draft.status : "") })}
        >
          <option value="">Not set</option>
          <option value="completed">Completed</option>
          <option value="expected">Expected</option>
        </Select>
      </div>
      <TextField label="GPA" value={draft.gpa} onChange={(gpa) => set({ gpa: gpa === "" ? undefined : gpa })} />
      <ListField label="Honours" addLabel="Add honour" value={draft.honours} onChange={(honours) => set({ honours })} />
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-small text-muted-foreground">Coursework</legend>
        {draft.coursework.map((course, i) => (
          // Courses have no id. The index is the key, and every field is controlled.
          <div key={i} className={cn("space-y-3 rounded-2xl border p-4", course.exclude && "bg-secondary/40")}>
            <div className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                <TextField label={`Course ${i + 1}`} required value={course.name} onChange={(name) => setCourse(i, { name })} error={errorAt(`coursework.${i}`)} />
              </div>
              <IconButton
                label={`Remove course ${i + 1}`}
                className="mt-6"
                onClick={() => set({ coursework: draft.coursework.filter((_, j) => j !== i) })}
              >
                <TrashIcon />
              </IconButton>
            </div>
            <TagsField label="Tags" value={course.tags} onChange={(tags) => setCourse(i, { tags })} />
            <label className="flex items-center gap-2 text-small">
              <Switch checked={course.exclude} onCheckedChange={(exclude) => setCourse(i, { exclude })} /> Excluded
            </label>
          </div>
        ))}
        <AddButton onClick={() => set({ coursework: [...draft.coursework, { name: "", tags: [], exclude: false }] })}>
          Add course
        </AddButton>
      </fieldset>
      <ExcludeField value={draft.exclude} onChange={(exclude) => set({ exclude })} what="this school or its name" />
      <EditorFooter pending={pending} error={formError} onCancel={close} onDelete={remove} deleteLabel={draft.school || "this school"} />
    </EditorForm>
  );
}
