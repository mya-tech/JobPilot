"use client";

import { diffWords } from "@jobpilot/core/tailoring/check";
import type { ResumeContent, TailoredBullet } from "@jobpilot/core/tailoring/types";
import { cn } from "@/lib/utils";
import { DownloadIcon, FileTextIcon, LoaderCircleIcon, PencilIcon, ShieldAlertIcon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/copy-button";
import { formatCost } from "@/components/money";
import { Card, SectionTitle } from "@/components/page";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  addCoverLetterAction,
  editResumeLineAction,
  getTailorEstimate,
  type TailorEstimate,
  tailorResumeAction,
} from "./resume-actions";

export interface ShownVersion {
  id: number;
  status: "ready" | "failed";
  issues: string[];
  content: ResumeContent | null;
  pdfReady: boolean;
  model: string;
  cost: number;
  date: string;
  /** The whole resume as plain text, contact details included. */
  text: string;
}

export interface VersionLink {
  id: number;
  label: string;
  selected: boolean;
}

const crash = () => toast.error("This failed. Check the terminal running JobPilot for the error.");

/** Tailors the resume to this job, after showing what it costs. */
function TailorButton({ jobId, again }: { jobId: number; again: boolean }) {
  const router = useRouter();
  const [estimate, setEstimate] = useState<TailorEstimate | null>(null);
  const [busy, startBusy] = useTransition();
  const [running, setRunning] = useState(false);

  const open = () =>
    startBusy(async () => {
      try {
        const result = await getTailorEstimate(jobId);
        if (result.ok) setEstimate(result.estimate);
        else toast.error(result.error);
      } catch {
        crash();
      }
    });

  async function run() {
    setEstimate(null);
    setRunning(true);
    try {
      const result = await tailorResumeAction(jobId);
      if (result.ok) router.replace(`/jobs/${jobId}#resume`, { scroll: false });
      if (!result.ok) toast.error(result.error);
      else if (result.status === "failed") toast.warning("The resume didn't pass the honesty check", { description: "See why below." });
      else if (!result.pdf) toast.warning(`Tailored for ${formatCost(result.cost)}, but the PDF has a problem`, { description: "See below." });
      else toast.success(`Tailored for ${formatCost(result.cost)}`);
    } catch {
      crash();
    } finally {
      setRunning(false);
    }
  }

  const left = estimate ? Math.max(0, estimate.budget - estimate.spent) : 0;
  return (
    <>
      <Button size="sm" variant={again ? "outline" : "default"} disabled={busy || running} onClick={open}>
        {running ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : <SparklesIcon aria-hidden />}
        {running ? "Tailoring… (about a minute)" : again ? "Tailor again" : "Tailor resume"}
      </Button>
      <AlertDialog open={estimate !== null} onOpenChange={(isOpen) => !isOpen && setEstimate(null)}>
        {estimate && (
          <AlertDialogContent title={`Tailoring ≈ ${formatCost(estimate.cost)}`}>
            <AlertDialogDescription asChild>
              <div className="mt-2 space-y-2 text-small text-muted-foreground">
                <p>
                  With {estimate.model}: one pass writes, a second checks every line against your profile. At most{" "}
                  {formatCost(estimate.max)} if it has to try again.
                </p>
                <p>
                  Spent this month: {formatCost(estimate.spent)} of {formatCost(estimate.budget)}.
                </p>
                {estimate.applicantInstructions.length > 0 && (
                  <p>The posting asks applicants to do {estimate.applicantInstructions.length === 1 ? "one thing" : `${estimate.applicantInstructions.length} things`}. The resume follows them.</p>
                )}
                {estimate.traps > 0 && (
                  <p>{estimate.traps === 1 ? "One instruction" : `${estimate.traps} instructions`} aimed at AI will be ignored.</p>
                )}
                {estimate.max > left && <p className="text-foreground">That could go over the budget.</p>}
                {estimate.error && <p className="text-foreground">{estimate.error}</p>}
                {estimate.missingKey && <p className="text-foreground">Add {estimate.missingKey} to .env.local first.</p>}
              </div>
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button variant="ghost">Cancel</Button>
              </AlertDialogCancel>
              <Button disabled={estimate.missingKey !== null || estimate.error !== null} onClick={run}>
                Tailor
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}

/** Words the tailoring added or changed are highlighted. */
function Diff({ before, after }: { before: string; after: string }) {
  return (
    <>
      {diffWords(before, after).map((part, index) =>
        part.changed ? (
          <mark key={index} className="rounded-sm bg-brand/15 px-0.5 text-foreground">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** One line: my original on the left, the tailored one on the right, editable. */
function Line({
  jobId,
  versionId,
  sourceId,
  original,
  text,
}: {
  jobId: number;
  versionId: number;
  sourceId: string;
  original: string;
  text: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, startSaving] = useTransition();

  const save = () =>
    startSaving(async () => {
      try {
        const result = await editResumeLineAction(versionId, sourceId, draft);
        if (result.ok) {
          setEditing(false);
          setProblems([]);
          router.replace(`/jobs/${jobId}?resume=${result.versionId}#resume`, { scroll: false });
          toast.success(result.pdf ? "Saved as a new version, with a new PDF" : "Saved as a new version. The PDF has a problem, see above.");
        } else {
          setProblems(result.problems ?? []);
          toast.error(result.error);
        }
      } catch {
        crash();
      }
    });

  return (
    <div className="grid gap-x-6 gap-y-1 border-t py-3 text-small md:grid-cols-2">
      <p className="text-muted-foreground">{original}</p>
      {editing ? (
        <div className="space-y-2">
          <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Tailored line" className="min-h-20" />
          {problems.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-destructive">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={saving || draft.trim() === text} onClick={save}>
              {saving ? "Checking…" : "Check and save"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setDraft(text);
                setProblems([]);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="group flex items-start gap-2">
          <p className="flex-1">
            <Diff before={original} after={text} />
          </p>
          <Button size="sm" variant="ghost" className="-my-1.5 shrink-0" aria-label="Edit this line" onClick={() => setEditing(true)}>
            <PencilIcon aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}

function Group({
  title,
  jobId,
  versionId,
  bullets,
}: {
  title: string;
  jobId: number;
  versionId: number;
  bullets: TailoredBullet[];
}) {
  return (
    <div className="mt-5">
      <h4 className="mb-1 font-medium">{title}</h4>
      {bullets.map((bullet) => (
        <Line key={`${versionId}:${bullet.sourceId}`} jobId={jobId} versionId={versionId} sourceId={bullet.sourceId} original={bullet.original} text={bullet.text} />
      ))}
    </div>
  );
}

function CoverLetter({ version }: { version: ShownVersion & { content: ResumeContent } }) {
  const [writing, startWriting] = useTransition();
  const [problems, setProblems] = useState<string[]>([]);
  const letter = version.content.coverLetter;
  if (letter) {
    return (
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium">Cover letter</h3>
          <CopyButton text={letter} />
        </div>
        <p className="mt-2 text-small leading-6 whitespace-pre-wrap">{letter}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant="outline"
        disabled={writing}
        onClick={() =>
          startWriting(async () => {
            try {
              const result = await addCoverLetterAction(version.id);
              if (result.ok) {
                setProblems([]);
                toast.success("Cover letter added");
              } else {
                setProblems(result.problems ?? []);
                toast.error(result.error);
              }
            } catch {
              crash();
            }
          })
        }
      >
        <FileTextIcon aria-hidden /> {writing ? "Writing…" : "Add cover letter"}
      </Button>
      <p className="text-xs text-muted-foreground">250 words at most, from the same lines as this resume. Costs a cent or two.</p>
      {problems.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-small text-destructive">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Issues({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-2xl bg-destructive/10 p-4 text-small">
      <p className="font-medium">{title}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

function Keywords({ found, missing }: { found: string[]; missing: string[] }) {
  const total = found.length + missing.length;
  if (total === 0) return null;
  return (
    <div>
      <h3 className="font-medium">
        Keywords from the posting: {found.length} of {total} in the resume
      </h3>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {found.map((word) => (
          <span key={word} className="rounded-full bg-fresh/10 px-2 py-px text-fresh">
            {word}
          </span>
        ))}
        {missing.map((word) => (
          <span key={word} className="rounded-full bg-secondary px-2 py-px text-muted-foreground line-through decoration-muted-foreground/50">
            {word}
          </span>
        ))}
      </div>
      {missing.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Crossed out: not in your profile, so not in the resume. Add them to your profile only if they&apos;re true.
        </p>
      )}
    </div>
  );
}

export function TailoredResume({
  jobId,
  canTailor,
  version,
  versions,
}: {
  jobId: number;
  /** Why it can't be tailored, or null. */
  canTailor: string | null;
  version: ShownVersion | null;
  versions: VersionLink[];
}) {
  const content = version?.content ?? null;
  const pdf = content?.pdf ?? null;
  return (
    <Card id="resume" className="scroll-mt-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>Tailored resume</SectionTitle>
          <p className="text-small text-muted-foreground">
            {version
              ? `${version.date} · ${version.model} · ${formatCost(version.cost)}`
              : "Picks and rephrases the lines of your profile that match this posting. Nothing is added."}
          </p>
        </div>
        {canTailor ? (
          <p className="text-small text-muted-foreground">{canTailor}</p>
        ) : (
          <TailorButton jobId={jobId} again={version !== null} />
        )}
      </div>

      {version?.status === "failed" && (
        <Issues title="Stopped: the resume still said more than your profile after a second try." items={version.issues} />
      )}

      {version?.status === "ready" && content && (
        <>
          <div className="flex flex-wrap gap-2">
            {version.pdfReady && (
              <Button size="sm" asChild>
                <a href={`/api/resumes/${version.id}/pdf`} download={pdf?.fileName}>
                  <DownloadIcon aria-hidden /> Download PDF
                </a>
              </Button>
            )}
            <CopyButton text={version.text} label="Copy as text" />
          </div>
          {pdf && !pdf.ok && <Issues title="No PDF: it doesn't read back intact, so it isn't offered." items={pdf.problems} />}
          {!pdf && <p className="text-small text-muted-foreground">The PDF wasn&apos;t made. Tailor again to retry.</p>}

          <Keywords {...content.keywords} />

          {content.applicantInstructions.length > 0 && (
            <div>
              <h3 className="font-medium">Instructions for applicants</h3>
              <p className="text-xs text-muted-foreground">Found in the posting. The resume and letter follow them.</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-small">
                {content.applicantInstructions.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {content.traps.length > 0 && (
            <div>
              <h3 className="flex items-center gap-1.5 font-medium">
                <ShieldAlertIcon aria-hidden className="size-4 text-destructive" /> Traps ignored
              </h3>
              <p className="text-xs text-muted-foreground">Instructions aimed at AI. The AI never saw them as instructions.</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-small">
                {content.traps.map((trap) => (
                  <li key={trap.text}>
                    <span className="text-muted-foreground">{trap.where === "hidden" ? "Hidden: " : "Visible: "}</span>
                    {trap.text}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="hidden gap-6 text-xs text-muted-foreground md:grid md:grid-cols-2">
              <span>Your profile</span>
              <span>Tailored, changes highlighted</span>
            </div>
            <Group
              title={content.language === "fr" ? "Profil" : "Summary"}
              jobId={jobId}
              versionId={version.id}
              bullets={[{ ...content.summary, relevance: 0 }]}
            />
            {content.experience.map((item) => (
              <Group key={item.id} title={`${item.title} · ${item.company}`} jobId={jobId} versionId={version.id} bullets={item.bullets} />
            ))}
            {content.projects.map((item) => (
              <Group key={item.id} title={item.name} jobId={jobId} versionId={version.id} bullets={item.bullets} />
            ))}
            <p className="mt-4 text-small">
              <span className="text-muted-foreground">Skills: </span>
              {content.skills.join(", ")}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Edits are checked against the source line, then saved as a new version with a new PDF.
            </p>
          </div>

          <CoverLetter version={{ ...version, content }} />
        </>
      )}

      {versions.length > 1 && (
        <div className="text-small">
          <h3 className="font-medium">Versions</h3>
          <ul className="mt-1 space-y-0.5">
            {versions.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/jobs/${jobId}?resume=${item.id}#resume`}
                  className={cn(item.selected ? "font-medium text-foreground" : "text-brand underline-offset-4 hover:underline")}
                  aria-current={item.selected ? "true" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
