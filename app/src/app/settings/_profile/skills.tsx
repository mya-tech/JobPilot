"use client";

import { SKILL_LEVELS, type Skills } from "@jobpilot/core/knowledge/schema";
import { cn } from "@/lib/utils";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { Rows } from "@/components/rows";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { saveSkillsAction } from "./actions";
import { EditableRow, EditorFooter, EditorForm, IconButton, ToFill, useSave } from "./fields";

type Group = keyof Skills;
const GROUPS: { group: Group; label: string }[] = [
  { group: "languages", label: "Languages" },
  { group: "frameworks", label: "Frameworks" },
  { group: "ai", label: "AI" },
  { group: "cloudDevops", label: "Cloud & DevOps" },
  { group: "databasesTools", label: "Databases & tools" },
];
const LEVEL_LABELS = { strong: "Strong", working: "Working", light: "Light" } as const;

export function SkillsSection({ skills }: { skills: Skills }) {
  return (
    <Rows>
      {GROUPS.map(({ group, label }) => (
        <EditableRow
          key={group}
          target={`skills/${group}`}
          label={label}
          value={
            skills[group].length === 0 ? (
              <ToFill />
            ) : (
              <span className="mt-1 flex flex-wrap gap-1.5">
                {skills[group].map((skill, i) => (
                  <span
                    // Two skills can share a name until I fix it, so the position is part of the key.
                    key={`${i}-${skill.name}`}
                    title={LEVEL_LABELS[skill.level]}
                    className={cn("rounded-full bg-secondary px-2.5 py-0.5 text-xs text-foreground", skill.exclude && "text-muted-foreground line-through")}
                  >
                    {skill.name} <span className="text-muted-foreground">· {LEVEL_LABELS[skill.level]}</span>
                  </span>
                ))}
              </span>
            )
          }
          editor={(close) => <SkillsEditor skills={skills} group={group} close={close} />}
        />
      ))}
    </Rows>
  );
}

function SkillsEditor({ skills, group, close }: { skills: Skills; group: Group; close: () => void }) {
  const [list, setList] = useState(skills[group]);
  const { pending, run, errorAt, formError } = useSave();
  const set = (i: number, change: Partial<Skills[Group][number]>) => setList(list.map((s, j) => (j === i ? { ...s, ...change } : s)));

  return (
    <EditorForm onSubmit={() => run(() => saveSkillsAction({ ...skills, [group]: list }), close)}>
      <ul className="space-y-2">
        {list.map((skill, i) => {
          const error = errorAt(`${group}.${i}`);
          return (
            // A new skill has no name yet, so its position is its key.
            <li key={i} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={`Skill ${i + 1}`}
                aria-invalid={error ? true : undefined}
                placeholder="Skill"
                autoFocus={i === list.length - 1 && skill.name === ""}
                className="h-10 w-48 rounded-xl px-3.5 shadow-none"
                value={skill.name}
                onChange={(e) => set(i, { name: e.target.value })}
              />
              <Select aria-label={`Level of skill ${i + 1}`} value={skill.level} onChange={(e) => set(i, { level: e.target.value as (typeof SKILL_LEVELS)[number] })}>
                {SKILL_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {LEVEL_LABELS[level]}
                  </option>
                ))}
              </Select>
              <label className="flex items-center gap-2 text-small text-muted-foreground">
                <Switch checked={skill.exclude} onCheckedChange={(exclude) => set(i, { exclude })} /> Excluded
              </label>
              <IconButton label={`Remove skill ${i + 1}`} onClick={() => setList(list.filter((_, j) => j !== i))}>
                <XIcon />
              </IconButton>
              {error && <p className="w-full text-small text-destructive">{error}</p>}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="text-small text-muted-foreground hover:text-foreground"
        onClick={() => setList([...list, { name: "", level: "working", exclude: false }])}
      >
        + Add skill
      </button>
      <EditorFooter pending={pending} error={formError} onCancel={close} />
    </EditorForm>
  );
}
