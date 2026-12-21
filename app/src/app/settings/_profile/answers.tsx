"use client";

import { type Answer, type Answers, isMissing } from "@jobpilot/core/knowledge/schema";
import { useState } from "react";
import { Rows } from "@/components/rows";
import { Select } from "@/components/ui/select";
import { saveAnswerAction } from "./actions";
import { EditableRow, EditorFooter, EditorForm, TextField, ToFill, useSave, Value } from "./fields";

const LANGUAGES = [
  { lang: "en", label: "English" },
  { lang: "fr", label: "French" },
] as const;

export function AnswersSection({ answers }: { answers: Answers }) {
  return (
    <Rows>
      {Object.entries(answers).map(([key, entry]) => (
        <EditableRow
          key={key}
          target={`answers/${key}`}
          label={entry.question}
          value={
            isMissing(entry.answer.en) && isMissing(entry.answer.fr) ? (
              <ToFill />
            ) : (
              <>
                EN: <Value value={entry.answer.en} /> · FR: <Value value={entry.answer.fr} />
              </>
            )
          }
          editor={(close) => <AnswerEditor answerKey={key} entry={entry} close={close} />}
        />
      ))}
    </Rows>
  );
}

function AnswerEditor({ answerKey, entry, close }: { answerKey: string; entry: Answer; close: () => void }) {
  const [answer, setAnswer] = useState(entry.answer);
  // Answers aren't sent to the AI for scoring, so no re-score is offered.
  const { pending, run, errorAt, formError } = useSave({ scoring: false });
  const { options } = entry;

  return (
    <EditorForm onSubmit={() => run(() => saveAnswerAction(answerKey, answer), close)}>
      <div className="grid gap-4 sm:grid-cols-2">
        {LANGUAGES.map(({ lang, label }, i) =>
          options ? (
            <div key={lang} className="space-y-1.5">
              <label htmlFor={`${answerKey}-${lang}`} className="flex items-center gap-2 text-small text-muted-foreground">
                {label} {isMissing(answer[lang]) && <ToFill />}
              </label>
              <Select
                id={`${answerKey}-${lang}`}
                wrapperClassName="w-full"
                autoFocus={i === 0}
                aria-invalid={errorAt(lang) ? true : undefined}
                value={options.findIndex((o) => o[lang] === answer[lang])}
                // Picking an option sets both languages: they are the same answer.
                onChange={(e) => {
                  const option = options[Number(e.target.value)];
                  setAnswer(option ? { en: option.en, fr: option.fr } : { en: "", fr: "" });
                }}
              >
                <option value={-1}>Not answered</option>
                {options.map((option, index) => (
                  <option key={option.en} value={index}>
                    {option[lang]}
                  </option>
                ))}
              </Select>
              {errorAt(lang) && <p className="text-small text-destructive">{errorAt(lang)}</p>}
            </div>
          ) : (
            <TextField
              key={lang}
              label={label}
              multiline
              rows={2}
              required
              autoFocus={i === 0}
              value={answer[lang]}
              onChange={(text) => setAnswer({ ...answer, [lang]: text })}
              error={errorAt(lang)}
            />
          ),
        )}
      </div>
      <EditorFooter pending={pending} error={formError} onCancel={close} />
    </EditorForm>
  );
}
