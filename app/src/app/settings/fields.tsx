"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

interface FieldProps<T> {
  label: string;
  hint?: string;
  error?: string;
  value: T;
  onChange: (value: T) => void;
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

function Message({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  if (!hint && !error) return null;
  return (
    <p id={id} className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
      {error ?? hint}
    </p>
  );
}

/** Label and hint on the left, a small control on the right. */
function Row({
  id,
  label,
  hint,
  error,
  children,
}: Omit<FieldProps<never>, "value" | "onChange"> & { id: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <Message id={`${id}-message`} hint={hint} error={error} />
      </div>
      {children}
    </div>
  );
}

const controlProps = (id: string, hint?: string, error?: string) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": hint || error ? `${id}-message` : undefined,
});

export function SwitchField({ label, hint, error, value, onChange }: FieldProps<boolean>) {
  const id = useId();
  return (
    <Row id={id} label={label} hint={hint} error={error}>
      <Switch {...controlProps(id, hint, error)} checked={value} onCheckedChange={onChange} />
    </Row>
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
    <Row id={id} label={label} hint={hint} error={error}>
      <Input
        {...controlProps(id, hint, error)}
        type="number"
        min={0}
        step={step}
        className="w-24 shrink-0"
        // An empty box is NaN, which the schema reports as "Enter a number".
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </Row>
  );
}

export function TimeField({ label, hint, error, value, onChange }: FieldProps<string>) {
  const id = useId();
  return (
    <Row id={id} label={label} hint={hint} error={error}>
      <Input
        {...controlProps(id, hint, error)}
        type="time"
        className="w-32 shrink-0"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Row>
  );
}

export function ListField({ label, hint, error, value, onChange }: FieldProps<string[]>) {
  const id = useId();
  // Keeps blank lines while typing. Only the cleaned list is passed up.
  const [text, setText] = useState(value.join("\n"));
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        {...controlProps(id, hint, error)}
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
      <Message id={`${id}-message`} hint={hint} error={error} />
    </div>
  );
}

export function TextField({ label, hint, error, value, onChange }: FieldProps<string>) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input {...controlProps(id, hint, error)} value={value} onChange={(event) => onChange(event.target.value)} />
      <Message id={`${id}-message`} hint={hint} error={error} />
    </div>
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
    <Row id={id} label={label} hint={hint} error={error}>
      <select
        {...controlProps(id, hint, error)}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className="h-8 shrink-0 rounded-lg border border-input bg-background px-2 text-sm"
      >
        {(Object.keys(options) as T[]).map((option) => (
          <option key={option} value={option}>
            {options[option]}
          </option>
        ))}
      </select>
    </Row>
  );
}
