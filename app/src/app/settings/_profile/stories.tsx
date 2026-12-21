"use client";

import { isMissing, type Story } from "@jobpilot/core/knowledge/schema";
import { useState } from "react";
import { Rows } from "@/components/rows";
import { deleteStoryAction, moveStoryAction, saveStoryAction } from "./actions";
import { AddButton, EditableRow, EditorFooter, EditorForm, SavedMoveButtons, TagsField, TextField, ToFill, useSave } from "./fields";

const STAR = [
  { key: "situation", label: "Situation", hint: "Where you were and what was going on." },
  { key: "task", label: "Task", hint: "What you had to do." },
  { key: "action", label: "Action", hint: "What you did, yourself." },
  { key: "result", label: "Result", hint: "What changed. Numbers only if they're true." },
] as const;

type Draft = Omit<Story, "id"> & { id?: string };
const BLANK: Draft = { title: "", tags: [], situation: "", task: "", action: "", result: "" };

const missingParts = (story: Story) =>
  (["title", ...STAR.map((s) => s.key)] as const).filter((key) => isMissing(story[key])).length;

export function StoriesSection({ stories }: { stories: Story[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <Rows actions={<AddButton onClick={() => setAdding(true)}>Add story</AddButton>}>
      {stories.length === 0 && <p className="py-4 text-small text-muted-foreground">Nothing yet.</p>}
      {stories.map((story, index) => {
        const name = isMissing(story.title) ? `Story ${index + 1}` : story.title;
        const missing = missingParts(story);
        return (
          <EditableRow
            key={story.id}
            target={`stories/${story.id}`}
            label={isMissing(story.title) ? <span className="text-muted-foreground">{name}</span> : name}
            value={
              missing > 0 ? (
                <span className="inline-flex items-center gap-2">
                  <ToFill /> {missing} of 5 parts empty
                </span>
              ) : (
                story.tags.join(", ") || "No tags"
              )
            }
            name={name}
            actions={<SavedMoveButtons name={name} index={index} count={stories.length} move={(by) => moveStoryAction(story.id, by)} scoring={false} />}
            editor={(close) => <StoryEditor story={story} name={name} close={close} />}
          />
        );
      })}
      {adding && (
        <div className="py-4">
          <div className="rounded-2xl border p-4 sm:p-5">
            <h3 className="mb-4 font-medium">Add story</h3>
            <StoryEditor story={BLANK} name="this story" close={() => setAdding(false)} />
          </div>
        </div>
      )}
    </Rows>
  );
}

function StoryEditor({ story, name, close }: { story: Draft; name: string; close: () => void }) {
  const [draft, setDraft] = useState(story);
  // Stories aren't sent to the AI for scoring, so no re-score is offered.
  const { pending, run, errorAt, formError } = useSave({ scoring: false });
  const set = (change: Partial<Draft>) => setDraft({ ...draft, ...change });

  return (
    <EditorForm onSubmit={() => run(() => saveStoryAction(draft), close)}>
      <TextField label="Title" required autoFocus value={draft.title} onChange={(title) => set({ title })} error={errorAt("title")} />
      <TagsField label="Tags" value={draft.tags} onChange={(tags) => set({ tags })} hint="What it shows, e.g. teamwork, conflict, deadline. Separate with commas." />
      {STAR.map(({ key, label, hint }) => (
        <TextField
          key={key}
          label={label}
          hint={hint}
          multiline
          rows={4}
          required
          value={draft[key]}
          onChange={(text) => set({ [key]: text })}
          error={errorAt(key)}
        />
      ))}
      <EditorFooter
        pending={pending}
        error={formError}
        onCancel={close}
        onDelete={story.id ? () => run(() => deleteStoryAction(story.id), close) : undefined}
        deleteLabel={name}
      />
    </EditorForm>
  );
}
