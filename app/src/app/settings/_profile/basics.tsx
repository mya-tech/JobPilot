"use client";

import type { Basics, Language } from "@jobpilot/core/knowledge/schema";
import { cn } from "@/lib/utils";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { Rows } from "@/components/rows";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveBasicsAction, saveLanguagesAction } from "./actions";
import { EditableRow, EditorFooter, EditorForm, IconButton, TextField, useSave, Value } from "./fields";

type Field = "name" | "preferredName" | "email" | "phone" | "location" | "linkedin" | "github" | "portfolio";
const LINKS = ["linkedin", "github", "portfolio"] as const;
type LinkField = (typeof LINKS)[number];
const isLink = (field: Field): field is LinkField => (LINKS as readonly string[]).includes(field);

const FIELDS: { field: Field; label: string; type?: "email" | "tel" | "url"; hint?: string }[] = [
  { field: "name", label: "Name" },
  { field: "preferredName", label: "Preferred name", hint: "Leave empty to use your name." },
  { field: "email", label: "Email", type: "email" },
  { field: "phone", label: "Phone", type: "tel" },
  { field: "location", label: "Location" },
  { field: "linkedin", label: "LinkedIn", type: "url", hint: "Leave empty if you have none." },
  { field: "github", label: "GitHub", type: "url", hint: "Leave empty if you have none." },
  { field: "portfolio", label: "Portfolio", type: "url", hint: "Leave empty if you have none." },
];

const read = (basics: Basics, field: Field) => (isLink(field) ? basics.links[field] : basics[field]);

function withField(basics: Basics, field: Field, value: string): Basics {
  if (isLink(field)) return { ...basics, links: { ...basics.links, [field]: value.trim() === "" ? null : value } };
  // An empty preferred name means "use my name", so the key goes.
  if (field === "preferredName") return { ...basics, preferredName: value.trim() === "" ? undefined : value };
  return { ...basics, [field]: value };
}

export function BasicsSection({ basics, languages }: { basics: Basics; languages: Language[] }) {
  return (
    <Rows>
      {FIELDS.map(({ field, label, type, hint }) => (
        <EditableRow
          key={field}
          target={`basics/${field}`}
          label={label}
          value={<Value value={read(basics, field)} none={field === "preferredName" ? "Same as name" : "None"} />}
          editor={(close) => <BasicsEditor basics={basics} field={field} label={label} type={type} hint={hint} close={close} />}
        />
      ))}
      <EditableRow
        target="languages"
        label="Languages"
        value={
          languages.length === 0 ? (
            <Value value="" />
          ) : (
            languages.map((l, i) => (
              <span key={l.name} className={cn(l.exclude && "line-through")}>
                {i > 0 && ", "}
                {l.name} (<Value value={l.level} />)
              </span>
            ))
          )
        }
        editor={(close) => <LanguagesEditor languages={languages} close={close} />}
      />
    </Rows>
  );
}

function BasicsEditor({
  basics,
  field,
  label,
  type,
  hint,
  close,
}: {
  basics: Basics;
  field: Field;
  label: string;
  type?: "email" | "tel" | "url";
  hint?: string;
  close: () => void;
}) {
  const [value, setValue] = useState(read(basics, field) ?? "");
  const { pending, run, errorAt, formError } = useSave();
  const path = isLink(field) ? `links.${field}` : field;
  return (
    <EditorForm onSubmit={() => run(() => saveBasicsAction(withField(basics, field, value)), close)}>
      <TextField
        label={label}
        type={type}
        hint={hint}
        value={value}
        onChange={setValue}
        error={errorAt(path)}
        required={field !== "preferredName" && !isLink(field)}
        autoFocus
      />
      <EditorFooter pending={pending} error={formError} onCancel={close} />
    </EditorForm>
  );
}

function LanguagesEditor({ languages, close }: { languages: Language[]; close: () => void }) {
  const [list, setList] = useState(languages);
  const { pending, run, errorAt, formError } = useSave();
  const set = (i: number, change: Partial<Language>) => setList(list.map((l, j) => (j === i ? { ...l, ...change } : l)));

  return (
    <EditorForm onSubmit={() => run(() => saveLanguagesAction(list), close)}>
      <ul className="space-y-2">
        {list.map((language, i) => (
          // A new language has no name yet, so its position is its key.
          <li key={i} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`Language ${i + 1}`}
              aria-invalid={errorAt(`${i}.name`) ? true : undefined}
              placeholder="Language"
              className="h-10 w-40 rounded-xl px-3.5 shadow-none"
              value={language.name}
              onChange={(e) => set(i, { name: e.target.value })}
            />
            <Input
              aria-label={`Level of language ${i + 1}`}
              placeholder="Level, e.g. native"
              className="h-10 w-40 rounded-xl px-3.5 shadow-none"
              value={language.level}
              onChange={(e) => set(i, { level: e.target.value })}
            />
            <label className="flex items-center gap-2 text-small text-muted-foreground">
              <Switch checked={language.exclude} onCheckedChange={(exclude) => set(i, { exclude })} /> Excluded
            </label>
            <IconButton label={`Remove language ${i + 1}`} onClick={() => setList(list.filter((_, j) => j !== i))}>
              <XIcon />
            </IconButton>
            {errorAt(`${i}`) && <p className="w-full text-small text-destructive">{errorAt(`${i}`)}</p>}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="text-small text-muted-foreground hover:text-foreground"
        onClick={() => setList([...list, { name: "", level: "", exclude: false }])}
      >
        + Add language
      </button>
      <EditorFooter pending={pending} error={formError} onCancel={close} />
    </EditorForm>
  );
}
