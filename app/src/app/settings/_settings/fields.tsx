"use client";

import { PencilIcon } from "lucide-react";
import { useId, useState } from "react";
import { Row, Rows } from "@/components/rows";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

interface FieldProps<T> {
  label: string;
  hint?: string;
  error?: string;
  value: T;
  onChange: (value: T) => void;
}

/** A group of settings: a title, then rows split by hairlines. */
export function Section({
  title,
  description,
  children,
}: {
  /** Left out when it would repeat the page title. */
  title?: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Rows title={title} description={description}>
      {children}
    </Rows>
  );
}

function Message({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  if (!hint && !error) return null;
  return (
    <span id={id} className={error ? "text-destructive" : undefined}>
      {error ?? hint}
    </span>
  );
}

/** Label and hint on the left, the control on the right. */
function FieldRow({
  id,
  label,
  hint,
  error,
  children,
  stack,
}: Omit<FieldProps<never>, "value" | "onChange"> & { id: string; children: React.ReactNode; stack?: boolean }) {
  return (
    <Row
      label={<Label htmlFor={id}>{label}</Label>}
      description={<Message id={`${id}-message`} hint={hint} error={error} />}
      stack={stack}
    >
      {children}
    </Row>
  );
}

const controlProps = (id: string, hint?: string, error?: string) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": hint || error ? `${id}-message` : undefined,
});

/** A small pill field for the right side of a row. */
const smallField = "h-9 text-small shadow-none";

export function SwitchField({ label, hint, error, value, onChange }: FieldProps<boolean>) {
  const id = useId();
  return (
    <FieldRow id={id} label={label} hint={hint} error={error}>
      <Switch {...controlProps(id, hint, error)} checked={value} onCheckedChange={onChange} />
    </FieldRow>
  );
}

export function NumberField({
  label,
  hint,
  error,
  value,
  onChange,
  step = 1,
}: FieldProps<number> & { step?: number }) {
  const id = useId();
  return (
    <FieldRow id={id} label={label} hint={hint} error={error}>
      <Input
        {...controlProps(id, hint, error)}
        type="number"
        min={0}
        step={step}
        className={`${smallField} w-24 text-right`}
        // An empty box is NaN, which the schema reports as "Enter a number".
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </FieldRow>
  );
}

export function TimeField({ label, hint, error, value, onChange }: FieldProps<string>) {
  const id = useId();
  return (
    <FieldRow id={id} label={label} hint={hint} error={error}>
      <Input
        {...controlProps(id, hint, error)}
        type="time"
        className={`${smallField} w-32`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </FieldRow>
  );
}

/** The value as text with a pencil, like "Alex Example ✎". The pencil opens the field under the row. */
function Editable({
  id,
  label,
  hint,
  error,
  summary,
  children,
}: Omit<FieldProps<never>, "value" | "onChange"> & { id: string; summary: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  // An error must be visible, so its field stays open.
  const editing = open || Boolean(error);
  return (
    <div className="py-4">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <Label htmlFor={id}>{label}</Label>
          <div className="mt-0.5 text-small text-muted-foreground">
            <Message id={`${id}-message`} hint={hint} error={error} />
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          {!editing && <span className="line-clamp-2 max-w-72 text-right text-small text-muted-foreground">{summary || "None"}</span>}
          <button
            type="button"
            aria-label={`${editing ? "Done editing" : "Edit"} ${label}`}
            aria-expanded={editing}
            onClick={() => setOpen(!editing)}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <PencilIcon aria-hidden className="size-4" />
          </button>
        </div>
      </div>
      {editing && <div className="mt-3">{children}</div>}
    </div>
  );
}

export function ListField({ label, hint, error, value, onChange }: FieldProps<string[]>) {
  const id = useId();
  // Keeps blank lines while typing. Only the cleaned list is passed up.
  const [text, setText] = useState(value.join("\n"));
  return (
    <Editable id={id} label={label} hint={hint ?? "One per line."} error={error} summary={value.join(", ")}>
      <Textarea
        {...controlProps(id, hint ?? "One per line.", error)}
        autoFocus
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(
            event.target.value
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean),
          );
        }}
      />
    </Editable>
  );
}

export function TextField({ label, hint, error, value, onChange }: FieldProps<string>) {
  const id = useId();
  return (
    <Editable id={id} label={label} hint={hint} error={error} summary={value}>
      <Input {...controlProps(id, hint, error)} autoFocus value={value} onChange={(event) => onChange(event.target.value)} />
    </Editable>
  );
}

export function SelectField<T extends string>({
  label,
  hint,
  error,
  value,
  onChange,
  options,
}: FieldProps<T> & { options: Record<T, string> }) {
  const id = useId();
  return (
    <FieldRow id={id} label={label} hint={hint} error={error}>
      <Select {...controlProps(id, hint, error)} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {(Object.keys(options) as T[]).map((option) => (
          <option key={option} value={option}>
            {options[option]}
          </option>
        ))}
      </Select>
    </FieldRow>
  );
}
