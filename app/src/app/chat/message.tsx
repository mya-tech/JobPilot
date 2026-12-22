"use client";

import type { ChatAction, ChatMessage } from "@jobpilot/core/chat";
import type { JobCard } from "@jobpilot/core/tools";
import { cn } from "@/lib/utils";
import { CheckIcon, CircleAlertIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { toast } from "sonner";
import { Match } from "@/components/badge";
import { Button } from "@/components/ui/button";
import { decideChatAction } from "./actions";

/** **Bold** and `code`, the only inline styles the assistant is asked to use. */
function Inline({ text }: { text: string }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={index} className="rounded bg-secondary px-1 py-px text-[0.9em]">{part.slice(1, -1)}</code>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

const LIST_ITEM = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

/**
 * Paragraphs and lists from the assistant's light Markdown. Rendered as React
 * elements, so nothing in the text can become HTML.
 */
export function Markdown({ text }: { text: string }) {
  const blocks: Block[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^#{1,6}\s+/, "");
    const last = blocks.at(-1);
    const item = LIST_ITEM.exec(line);
    if (!line.trim()) {
      blocks.push({ kind: "p", lines: [] });
    } else if (item) {
      const kind = item[1] ? "ol" : "ul";
      if (last?.kind === kind) last.items.push(item[2] ?? "");
      else blocks.push({ kind, items: [item[2] ?? ""] });
    } else if (last?.kind === "p") {
      last.lines.push(line);
    } else {
      blocks.push({ kind: "p", lines: [line] });
    }
  }
  return (
    <div className="space-y-3 leading-7">
      {blocks.map((block, index) => {
        if (block.kind === "p") {
          if (block.lines.length === 0) return null;
          return (
            <p key={index}>
              {block.lines.map((line, i) => (
                <Fragment key={i}>
                  {i > 0 && <br />}
                  <Inline text={line} />
                </Fragment>
              ))}
            </p>
          );
        }
        const List = block.kind;
        return (
          <List key={index} className={cn("space-y-1 pl-6", List === "ul" ? "list-disc" : "list-decimal")}>
            {block.items.map((item, i) => (
              <li key={i} className="pl-1">
                <Inline text={item} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

function JobCards({ cards }: { cards: JobCard[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {cards.map((card) => (
        <li key={card.id}>
          <Link
            href={`/jobs/${card.id}`}
            className="block h-full rounded-2xl border px-4 py-3 outline-none hover:bg-secondary/60 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="block truncate font-medium">{card.title}</span>
            <span className="block truncate text-small text-muted-foreground">
              {card.company}
              {card.location && ` · ${card.location}`}
              {card.remote && !card.location?.toLowerCase().includes("remote") && " · Remote"}
            </span>
            <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
              <Match score={card.fitScore} />
              {card.priority && <span className="text-muted-foreground">{card.priority} priority</span>}
              <span className="text-muted-foreground">Posted {card.posted} ago</span>
              {card.applicationStatus && (
                <span className="rounded-full bg-secondary px-2 py-px text-xs first-letter:uppercase">
                  {card.applicationStatus}
                </span>
              )}
              {card.closed && <span className="rounded-full bg-secondary px-2 py-px text-xs">Closed</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const DECIDED: Record<Exclude<ChatAction["status"], "pending">, { label: string; icon: typeof CheckIcon }> = {
  done: { label: "Done", icon: CheckIcon },
  cancelled: { label: "Cancelled", icon: XIcon },
  failed: { label: "Failed", icon: CircleAlertIcon },
};

/** Nothing happens until I press Confirm. */
function ActionCard({ messageId, action: initial }: { messageId: number; action: ChatAction }) {
  const [action, setAction] = useState(initial);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const decide = (decision: "confirm" | "cancel") =>
    startTransition(async () => {
      const result = await decideChatAction(messageId, action.id, decision);
      if (result.error) toast.error(result.error);
      const updated = result.message?.actions.find((a) => a.id === action.id);
      if (updated) {
        setAction(updated);
        if (updated.status === "failed") toast.error(updated.error ?? "The change failed");
      }
      router.refresh();
    });

  const decided = action.status === "pending" ? null : DECIDED[action.status];
  return (
    <div className="rounded-2xl border p-4">
      <p className="text-small text-muted-foreground">{decided ? "Proposed change" : "Confirm this change?"}</p>
      <p className="mt-1">{action.summary}</p>
      {decided ? (
        <p
          className={cn(
            "mt-3 inline-flex items-center gap-1.5 text-small",
            action.status === "failed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <decided.icon aria-hidden className="size-4" />
          {decided.label}
          {action.error && `: ${action.error}`}
          {action.status === "done" && action.link && (
            <Link href={action.link} className="ml-2 text-brand underline-offset-4 hover:underline">
              View
            </Link>
          )}
        </p>
      ) : (
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={pending} onClick={() => decide("confirm")}>
            {pending ? "Working…" : "Confirm"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => decide("cancel")}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

export function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-3xl bg-secondary px-4 py-2.5 leading-7 break-words whitespace-pre-wrap sm:max-w-[70%]">
        {text}
      </p>
    </div>
  );
}

export function AssistantMessage({ message }: { message: ChatMessage }) {
  return (
    <div className="space-y-4">
      {message.content && <Markdown text={message.content} />}
      {message.cards.length > 0 && <JobCards cards={message.cards} />}
      {message.actions.map((action) => (
        <ActionCard key={action.id} messageId={message.id} action={action} />
      ))}
      {message.error && (
        <p className="flex items-start gap-2 text-small text-destructive">
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {message.error}
        </p>
      )}
    </div>
  );
}
