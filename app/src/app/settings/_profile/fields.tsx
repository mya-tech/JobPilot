"use client";

import { isMissing } from "@jobpilot/core/knowledge/schema";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, ChevronUpIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { createContext, useContext, useId, useState, useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { SaveResult } from "./actions";

// --- Saving ---

/** Set once a save changed what the AI reads about me, to offer a re-score. */
const ProfileChanged = createContext<{ changed: boolean; setChanged: (changed: boolean) => void }>({
  changed: false,
  setChanged: () => {},
});

export function ProfileChangedProvider({ children }: { children: React.ReactNode }) {
  const [changed, setChanged] = useState(false);
  return <ProfileChanged.Provider value={{ changed, setChanged }}>{children}</ProfileChanged.Provider>;
}

export const useProfileChanged = () => useContext(ProfileChanged);

const FAILED: SaveResult = {
  ok: false,
  error: "This failed. Check the terminal running JobPilot for the error.",
  issues: [],
};

/**
 * Runs a save and keeps its field issues. `scoring`: the save changes what the
 * AI reads (profile.json), so a re-score is offered. Answers and stories don't.
 */
export function useSave({ scoring = true }: { scoring?: boolean } = {}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SaveResult | null>(null);
  const { setChanged } = useProfileChanged();

  function run(action: () => Promise<SaveResult>, onSaved?: () => void) {
    startTransition(async () => {
      const saved = await action().catch(() => FAILED);
      setResult(saved);
      if (!saved.ok) {
        toast.error(saved.error);
        return;
      }
      toast.success("Saved");
      if (scoring) setChanged(true);
      onSaved?.();
    });
  }

  const issues = result && !result.ok ? result.issues : [];
  /** The first problem at this path or inside it, e.g. "bullets.1" covers "bullets.1.text". */
  const errorAt = (path: string) =>
    issues.find((issue) => issue.path === path || issue.path.startsWith(`${path}.`))?.message;
  const formError =
    result && !result.ok
      ? [result.error, ...issues.filter((issue) => issue.path === "").map((issue) => issue.message)].join(" ")
      : null;
  return { pending, run, errorAt, formError };
}

// --- Display ---

export function ToFill() {
  return (
    <span className="inline-flex shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      To fill
    </span>
  );
}

export function ExcludedBadge() {
  return (
    <span className="ml-1.5 inline-flex rounded-full bg-secondary px-2 py-px align-middle text-xs font-normal text-muted-foreground">
      Excluded
    </span>
  );
}

/** The value, or "To fill" while it's empty or a TODO. */
export function Value({ value, none = "None" }: { value: string | null | undefined; none?: string }) {
  if (value === null) return none;
  return isMissing(value) ? <ToFill /> : value;
}

const monthFormat = new Intl.DateTimeFormat("en-CA", { month: "short", year: "numeric", timeZone: "UTC" });

export function Month({ value }: { value: string | null | undefined }) {
  if (value === null) return "Present";
  return isMissing(value) ? <ToFill /> : monthFormat.format(new Date(`${value}-01T00:00:00Z`));
}

export function Dates({ start, end }: { start: string | undefined; end: string | null | undefined }) {
  return (
    <>
      <Month value={start} /> – <Month value={end} />
    </>
  );
}

// --- Rows ---

const subscribeHash = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};
const readHash = () => decodeURIComponent(window.location.hash.slice(1));

/** Open while the URL ends with #target, so a link from the Gaps panel opens the right field. */
function useTarget(target: string) {
  const hash = useSyncExternalStore(subscribeHash, readHash, () => "");
  const [opened, setOpened] = useState(false);
  const close = () => {
    setOpened(false);
    if (readHash() === target) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
  };
  return { open: opened || hash === target, setOpened, close };
}

/**
 * The Settings row pattern: label and muted value on the left, a pencil on the
 * right. The editor opens under the row, never over the page.
 */
export function EditableRow({
  target,
  label,
  value,
  excluded = false,
  actions,
  name,
  editor,
}: {
  /** The anchor the Gaps panel links to, e.g. "experience/exp-acme". */
  target: string;
  label: React.ReactNode;
  value?: React.ReactNode;
  excluded?: boolean;
  /** Before the pencil, e.g. move buttons. */
  actions?: React.ReactNode;
  /** For the pencil's label when `label` isn't plain text. */
  name?: string;
  editor: (close: () => void) => React.ReactNode;
}) {
  const { open, setOpened, close } = useTarget(target);
  const editName = name ?? (typeof label === "string" ? label : undefined);

  return (
    <div id={target} className="scroll-mt-24 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className={cn("min-w-0", excluded && "text-muted-foreground")}>
          <div className="break-words">
            {label}
            {excluded && <ExcludedBadge />}
          </div>
          {value !== undefined && <div className="mt-0.5 text-small break-words text-muted-foreground">{value}</div>}
        </div>
        <div className="-mr-2 flex shrink-0 items-center">
          {actions}
          <IconButton
            label={editName ? `Edit ${editName}` : "Edit"}
            aria-expanded={open}
            onClick={() => (open ? close() : setOpened(true))}
          >
            <PencilIcon />
          </IconButton>
        </div>
      </div>
      {open && <div className="mt-4 rounded-2xl border p-4 sm:p-5">{editor(close)}</div>}
    </div>
  );
}

export function IconButton({
  label,
  children,
  className,
  ...props
}: { label: string } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-4",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/** Up and down, for the order items appear in. */
export function MoveButtons({
  name,
  index,
  count,
  onMove,
  disabled,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (by: -1 | 1) => void;
  disabled?: boolean;
}) {
  if (count < 2) return null;
  return (
    <>
      <IconButton label={`Move ${name} up`} disabled={disabled || index === 0} onClick={() => onMove(-1)}>
        <ChevronUpIcon />
      </IconButton>
      <IconButton label={`Move ${name} down`} disabled={disabled || index === count - 1} onClick={() => onMove(1)}>
        <ChevronDownIcon />
      </IconButton>
    </>
  );
}

/** Move buttons that save the new order right away. */
export function SavedMoveButtons({
  name,
  index,
  count,
  move,
  scoring = true,
}: {
  name: string;
  index: number;
  count: number;
  move: (by: -1 | 1) => Promise<SaveResult>;
  scoring?: boolean;
}) {
  const { pending, run } = useSave({ scoring });
  return <MoveButtons name={name} index={index} count={count} disabled={pending} onMove={(by) => run(() => move(by))} />;
}

export function AddButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      <PlusIcon aria-hidden /> {children}
    </Button>
  );
}

// --- Editors ---

/** Save, Cancel and an optional Delete, kept in view at the bottom of a long form. */
export function EditorFooter({
  pending,
  error,
  onCancel,
  onDelete,
  deleteLabel,
}: {
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onDelete?: () => void;
  /** What is deleted, for the confirmation. */
  deleteLabel?: string;
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-1 mt-5 bg-background px-1 py-3">
      {error && (
        <p role="alert" className="mb-3 text-small text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        {onDelete && <DeleteButton label={deleteLabel ?? "this item"} onDelete={onDelete} disabled={pending} />}
      </div>
    </div>
  );
}

function DeleteButton({ label, onDelete, disabled }: { label: string; onDelete: () => void; disabled: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="ml-auto text-destructive hover:text-destructive"
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        <Trash2Icon aria-hidden /> Delete
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent title={`Delete ${label}?`}>
          <AlertDialogDescription className="mt-2 text-small text-muted-foreground">
            A backup of the file is kept in storage/backups. To hide it from employers but keep it, use Excluded instead.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="ghost">Cancel</Button>
            </AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false);
                onDelete();
              }}
            >
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** A form that saves on Enter in a single-line field, like any form. */
export function EditorForm({ onSubmit, children }: { onSubmit: () => void; children: React.ReactNode }) {
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

function FieldShell({
  id,
  label,
  error,
  hint,
  missing,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  missing?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Label htmlFor={id} className="text-small text-muted-foreground">
          {label}
        </Label>
        {missing && <ToFill />}
      </div>
      {children}
      {(error || hint) && (
        <p id={`${id}-message`} className={cn("text-small", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

const describe = (id: string, error?: string, hint?: string) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": error || hint ? `${id}-message` : undefined,
});

const fieldSize = "h-10 rounded-xl px-3.5 text-body shadow-none";

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  multiline = false,
  rows = 3,
  required = false,
  autoFocus,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  multiline?: boolean;
  rows?: number;
  /** Shows "To fill" while empty or a TODO. */
  required?: boolean;
  autoFocus?: boolean;
  type?: "text" | "email" | "tel" | "url";
  placeholder?: string;
}) {
  const id = useId();
  const props = { ...describe(id, error, hint), value: value ?? "", autoFocus, placeholder };
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} missing={required && isMissing(value)}>
      {multiline ? (
        <Textarea {...props} rows={rows} className="rounded-xl text-body shadow-none" onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input {...props} type={type} className={fieldSize} onChange={(e) => onChange(e.target.value)} />
      )}
    </FieldShell>
  );
}

/**
 * YYYY-MM. A TODO stays as it is until a month is picked. With `present`, the
 * switch sets null, which means "still there".
 */
export function MonthField({
  label,
  value,
  onChange,
  error,
  present = false,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  error?: string;
  present?: boolean;
}) {
  const id = useId();
  const isPresent = value === null;
  const valid = typeof value === "string" && /^\d{4}-\d{2}$/.test(value);
  const todo = typeof value === "string" && !valid && value.trim() !== "" ? value : undefined;
  return (
    <FieldShell id={id} label={label} error={error} hint={todo} missing={!isPresent && isMissing(value ?? undefined)}>
      <div className="flex flex-wrap items-center gap-3">
        {!isPresent && (
          <Input
            {...describe(id, error, todo)}
            type="month"
            placeholder="YYYY-MM"
            className={cn(fieldSize, "w-44")}
            value={valid ? value : ""}
            onChange={(e) => onChange(e.target.value || (todo ?? ""))}
          />
        )}
        {present && (
          <label className="flex items-center gap-2 text-small">
            <Switch checked={isPresent} onCheckedChange={(on) => onChange(on ? null : "")} />
            Present
          </label>
        )}
      </div>
    </FieldShell>
  );
}

/** Comma-separated, e.g. tags or a tech stack. */
export function TagsField({
  label,
  value,
  onChange,
  hint = "Separate with commas.",
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  hint?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value.join(", "));
  return (
    <FieldShell id={id} label={label} hint={hint}>
      <Input
        {...describe(id, undefined, hint)}
        className={fieldSize}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(
            e.target.value
              .split(",")
              .map((part) => part.trim())
              .filter(Boolean),
          );
        }}
      />
    </FieldShell>
  );
}

/** One field per entry, for text that can contain commas: metrics, other wordings, honours. */
export function ListField({
  label,
  value,
  onChange,
  addLabel,
  multiline = false,
  hint,
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  addLabel: string;
  multiline?: boolean;
  hint?: string;
}) {
  const id = useId();
  const set = (i: number, text: string) => onChange(value.map((old, j) => (j === i ? text : old)));
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-small text-muted-foreground">{label}</legend>
      {hint && <p className="text-small text-muted-foreground">{hint}</p>}
      {value.map((entry, i) => (
        // Entries have no id, so the index is the key. Every field is controlled, so nothing is lost.
        <div key={i} className="flex items-start gap-1">
          {multiline ? (
            <Textarea
              id={`${id}-${i}`}
              aria-label={`${label} ${i + 1}`}
              rows={2}
              className="min-h-0 rounded-xl text-body shadow-none"
              value={entry}
              onChange={(e) => set(i, e.target.value)}
            />
          ) : (
            <Input
              id={`${id}-${i}`}
              aria-label={`${label} ${i + 1}`}
              className={fieldSize}
              value={entry}
              onChange={(e) => set(i, e.target.value)}
            />
          )}
          <IconButton label={`Remove ${label.toLowerCase()} ${i + 1}`} className="mt-1" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <XIcon />
          </IconButton>
        </div>
      ))}
      <button
        type="button"
        className="inline-flex items-center gap-1 text-small text-muted-foreground hover:text-foreground"
        onClick={() => onChange([...value, ""])}
      >
        <PlusIcon aria-hidden className="size-3.5" /> {addLabel}
      </button>
    </fieldset>
  );
}

export function ExcludeField({ value, onChange, what = "this" }: { value: boolean; onChange: (value: boolean) => void; what?: string }) {
  return (
    <label className="flex items-start gap-3 rounded-xl bg-secondary/60 px-3.5 py-3">
      <Switch className="mt-0.5" checked={value} onCheckedChange={onChange} />
      <span>
        <span className="block text-small">Excluded</span>
        <span className="block text-small text-muted-foreground">
          JobPilot never uses {what} in a resume, cover letter, answer or email.
        </span>
      </span>
    </label>
  );
}
