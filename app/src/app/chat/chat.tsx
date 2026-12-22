"use client";

import type { ChatMessage } from "@jobpilot/core/chat";
import { cn } from "@/lib/utils";
import {
  ArrowUpIcon,
  BarChart3Icon,
  BellIcon,
  BriefcaseIcon,
  CalendarCheckIcon,
  CircleAlertIcon,
  InboxIcon,
  LinkIcon,
  PlusIcon,
  SparklesIcon,
  SunIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StreamEvent } from "../api/chat/route";
import { AssistantMessage, Markdown, UserMessage } from "./message";

const SUGGESTION_ICONS = [CalendarCheckIcon, SparklesIcon, BellIcon, BarChart3Icon];

/** What the assistant is doing while I wait. */
const TOOL_LABELS: Record<string, string> = {
  get_today_summary: "Looking at today",
  search_jobs: "Searching jobs",
  get_job: "Reading the job",
  list_applications: "Checking applications",
  get_stats: "Counting",
  list_manual_queue: "Checking the manual queue",
  get_settings: "Reading the settings",
  shortlist_job: "Preparing a change",
  skip_job: "Preparing a change",
  update_settings: "Preparing a change",
  tailor_resume: "Preparing a change",
};

const menuItem =
  "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-body outline-none data-highlighted:bg-secondary [&_svg]:size-4 [&_svg]:text-muted-foreground";

function Composer({
  onSend,
  busy,
  autoFocus,
}: {
  onSend: (text: string) => void;
  busy: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = text.trim().length > 0 && !busy;

  // Grows with the text, up to about 8 lines.
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 208)}px`;
  }, [text]);

  const send = () => {
    if (!canSend) return;
    onSend(text.trim());
    setText("");
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className="flex items-end gap-1.5 rounded-[28px] border bg-background p-2 shadow-field focus-within:border-ring/60 dark:bg-secondary"
    >
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label="More"
          title="More"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-secondary dark:hover:bg-background/40"
        >
          <PlusIcon aria-hidden className="size-5" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side="top"
            align="start"
            sideOffset={8}
            className="z-50 min-w-52 rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
          >
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/jobs">
                <LinkIcon aria-hidden />
                Add a job by link
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/today">
                <SunIcon aria-hidden />
                Today
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/jobs">
                <BriefcaseIcon aria-hidden />
                All jobs
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={menuItem}>
              <Link href="/queue">
                <InboxIcon aria-hidden />
                Manual queue
              </Link>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <label htmlFor="chat-input" className="sr-only">
        Message JobPilot
      </label>
      <textarea
        id="chat-input"
        ref={ref}
        rows={1}
        value={text}
        autoFocus={autoFocus}
        placeholder="Ask about your job search"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // Enter sends, Shift+Enter starts a new line. Not while an accent is being typed.
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
        className="max-h-52 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 leading-6 outline-none placeholder:text-muted-foreground"
      />
      <button
        type="submit"
        disabled={!canSend}
        aria-label="Send"
        title="Send"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:bg-primary/20 disabled:text-background dark:disabled:bg-foreground/20"
      >
        <ArrowUpIcon aria-hidden className="size-5" />
      </button>
    </form>
  );
}

interface Streaming {
  text: string;
  tool: string | null;
}

interface Props {
  chatId: number | null;
  initialMessages: ChatMessage[];
  /** "Ready when you are, Mya". */
  greeting: string;
  suggestions: readonly { text: string }[];
}

/** The home page when empty, and any saved chat. */
export function Chat({ chatId: initialChatId, initialMessages, greeting, suggestions }: Props) {
  const [chatId, setChatId] = useState(initialChatId);
  const [messages, setMessages] = useState(initialMessages);
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const busy = streaming !== null;

  // Follows the answer as it streams, unless I scrolled up to read.
  useEffect(() => {
    const area = scroller.current;
    if (area && stick.current) area.scrollTop = area.scrollHeight;
  }, [messages, streaming]);

  async function send(text: string) {
    setError(null);
    stick.current = true;
    const pendingId = -Date.now();
    const optimistic: ChatMessage = {
      id: pendingId,
      role: "user",
      content: text,
      cards: [],
      actions: [],
      tools: [],
      error: null,
      cost: 0,
      createdAt: new Date(),
    };
    setMessages((list) => [...list, optimistic]);
    setStreaming({ text: "", tool: null });

    let newChat: number | null = null;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: chatId ?? undefined, text }),
      });
      if (!response.ok || !response.body) throw new Error(`JobPilot couldn't answer (${response.status})`);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines.filter(Boolean)) {
          const event = JSON.parse(line) as StreamEvent;
          if (event.type === "chat") {
            newChat = event.chat.id;
            setChatId(event.chat.id);
            // The address changes without reloading, so the answer keeps streaming.
            window.history.replaceState(null, "", `/chat/${event.chat.id}`);
          } else if (event.type === "user") {
            setMessages((list) => list.map((m) => (m.id === pendingId ? event.message : m)));
          } else if (event.type === "text") {
            setStreaming((s) => ({ text: (s?.text ?? "") + event.delta, tool: null }));
          } else if (event.type === "tool") {
            setStreaming((s) => ({ text: s?.text ?? "", tool: event.name }));
          } else if (event.type === "done") {
            setMessages((list) => [...list, event.message]);
          } else {
            setError(event.message);
          }
        }
      }
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setStreaming(null);
      // Updates "Recent" in the sidebar.
      if (newChat !== null || chatId !== null) router.refresh();
    }
  }

  if (messages.length === 0) {
    return (
      <div className="flex min-h-[calc(100dvh-3.25rem)] flex-col items-center justify-center px-4 pb-[12vh] md:min-h-dvh">
        <div className="w-full max-w-3xl">
          <h1 className="mb-7 text-center text-[1.75rem] leading-tight font-normal tracking-tight">{greeting}</h1>
          <Composer onSend={send} busy={busy} autoFocus />
          {error && <ErrorLine message={error} />}
          <ul aria-label="Suggestions" className="mx-auto mt-5 max-w-2xl divide-y">
            {suggestions.map((suggestion, index) => {
              const Icon = SUGGESTION_ICONS[index] ?? SparklesIcon;
              return (
                <li key={suggestion.text}>
                  <button
                    type="button"
                    onClick={() => send(suggestion.text)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <Icon aria-hidden className="size-[18px] shrink-0" />
                    {suggestion.text}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-3.25rem)] flex-col md:h-dvh">
      <div
        ref={scroller}
        onScroll={(event) => {
          const area = event.currentTarget;
          stick.current = area.scrollHeight - area.scrollTop - area.clientHeight < 80;
        }}
        className="flex-1 overflow-y-auto px-4"
      >
        <div className="mx-auto max-w-3xl space-y-8 py-8 md:py-12">
          {messages.map((message) =>
            message.role === "user" ? (
              <UserMessage key={message.id} text={message.content} />
            ) : (
              <AssistantMessage key={message.id} message={message} />
            ),
          )}
          {streaming && (
            <div aria-live="polite" className="space-y-3">
              {streaming.text && <Markdown text={streaming.text} />}
              {(streaming.tool || !streaming.text) && (
                <p className="flex items-center gap-2 text-small text-muted-foreground">
                  <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-foreground" />
                  {streaming.tool ? `${TOOL_LABELS[streaming.tool] ?? "Working"}…` : "Thinking…"}
                </p>
              )}
            </div>
          )}
          {error && <ErrorLine message={error} />}
        </div>
      </div>
      <div className="px-4 pb-4">
        <div className="mx-auto max-w-3xl">
          <Composer onSend={send} busy={busy} />
          <p className="mt-2 text-center text-xs text-muted-foreground">
            JobPilot answers from your data only. Changes wait for your confirmation.
          </p>
        </div>
      </div>
    </div>
  );
}

function ErrorLine({ message }: { message: string }) {
  return (
    <p role="alert" className={cn("mt-3 flex items-start gap-2 text-small text-destructive")}>
      <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      {message}
    </p>
  );
}
