import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getEnv } from "../env";
import { getAnthropicPrices, getCost } from "../scoring/cost";
import { MissingKeyError, ProviderError } from "../scoring/providers";
import { getChatModel, type Settings } from "../settings/schema";
import type { ToolSpec } from "../tools/registry";

/** A tool the model asked for. `input` is the parsed JSON, or the raw text when it isn't JSON. */
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** The conversation as the chat engine keeps it, whatever the provider. */
export type ModelMessage =
  | { role: "user"; text: string }
  /** `raw` is the provider's own copy, sent back as is (Anthropic needs its thinking blocks). */
  | { role: "assistant"; text: string; toolCalls: ToolCall[]; raw?: unknown }
  | { role: "tool"; results: { id: string; content: string }[] };

export interface ModelReply {
  text: string;
  toolCalls: ToolCall[];
  /** US dollars. */
  cost: number;
  /** False when the answer was cut off or refused. */
  complete: boolean;
  raw?: unknown;
}

export interface ChatRequest {
  system: string;
  messages: ModelMessage[];
  tools: ToolSpec[];
}

export interface ChatModel {
  name: string;
  /** Calls onText with each piece of text as it streams in. */
  complete(request: ChatRequest, onText: (delta: string) => void): Promise<ModelReply>;
}

const KEYS = { openrouter: "OPENROUTER_API_KEY", anthropic: "ANTHROPIC_API_KEY" } as const;
const MAX_TOKENS = 2000;

export interface ChatModelOptions {
  fetchFn?: typeof fetch;
}

export function createChatModel(ai: Settings["ai"], options: ChatModelOptions = {}): ChatModel {
  const key = getEnv(KEYS[ai.provider]);
  if (!key) throw new MissingKeyError(`Add ${KEYS[ai.provider]} to .env.local to chat`);
  const model = getChatModel(ai);
  return ai.provider === "openrouter" ? openRouter(key, model, options) : anthropic(key, model, options);
}

const parseArguments = (text: string): unknown => {
  try {
    return text.trim() ? JSON.parse(text) : {};
  } catch {
    return text;
  }
};

// OpenRouter streams OpenAI-style chunks. Only what's used is checked.
const chunkSchema = z.object({
  error: z.object({ message: z.string() }).optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        delta: z
          .object({
            content: z.string().nullish(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number(),
                  id: z.string().nullish(),
                  function: z.object({ name: z.string().nullish(), arguments: z.string().nullish() }).nullish(),
                }),
              )
              .nullish(),
          })
          .nullish(),
      }),
    )
    .optional(),
  usage: z.object({ cost: z.number().optional() }).nullish(),
});

const OPENROUTER_MESSAGES: Record<number, string> = {
  401: "OpenRouter refused the API key",
  402: "Your OpenRouter account has no credit left",
  429: "OpenRouter's rate limit was reached. Try again in a minute",
};

function toOpenAiMessages({ system, messages }: ChatRequest): Record<string, unknown>[] {
  return [
    { role: "system", content: system },
    ...messages.flatMap((message): Record<string, unknown>[] => {
      if (message.role === "user") return [{ role: "user", content: message.text }];
      if (message.role === "tool") {
        return message.results.map((result) => ({ role: "tool", tool_call_id: result.id, content: result.content }));
      }
      return [
        {
          role: "assistant",
          content: message.text || null,
          ...(message.toolCalls.length > 0 && {
            tool_calls: message.toolCalls.map((call) => ({
              id: call.id,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.input) },
            })),
          }),
        },
      ];
    }),
  ];
}

function openRouter(apiKey: string, model: string, { fetchFn = fetch }: ChatModelOptions): ChatModel {
  return {
    name: "OpenRouter",
    async complete(request, onText) {
      let response: Response;
      try {
        response = await fetchFn("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "http://localhost:3000",
            "X-OpenRouter-Title": "JobPilot",
            "X-Title": "JobPilot",
          },
          body: JSON.stringify({
            model,
            max_tokens: MAX_TOKENS,
            stream: true,
            stream_options: { include_usage: true },
            messages: toOpenAiMessages(request),
            tools: request.tools.map((tool) => ({
              type: "function",
              function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
            })),
            ...(/^~?anthropic\//.test(model) && { reasoning: { effort: "low" } }),
            // Only servers that really support tools.
            provider: { require_parameters: true },
          }),
          signal: AbortSignal.timeout(120_000),
        });
      } catch (error) {
        throw new ProviderError(`OpenRouter couldn't be reached: ${(error as Error).message}`);
      }
      if (!response.ok || !response.body) {
        const json: unknown = await response.json().catch(() => ({}));
        const message = z.object({ error: z.object({ message: z.string() }) }).safeParse(json).data?.error.message;
        throw new ProviderError(
          OPENROUTER_MESSAGES[response.status] ??
            `OpenRouter answered with an error (${response.status}): ${message ?? response.statusText}`,
        );
      }

      let text = "";
      let cost = 0;
      let finish: string | null | undefined;
      const calls: { id: string; name: string; arguments: string }[] = [];
      const decoder = new TextDecoder();
      let buffer = "";
      const handle = (line: string) => {
        // Lines starting with ":" are comments OpenRouter sends to keep the connection open.
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        const parsed = chunkSchema.safeParse(parseArguments(data));
        if (!parsed.success) return;
        const { error, choices = [], usage } = parsed.data;
        if (error) throw new ProviderError(`OpenRouter answered with an error: ${error.message}`);
        if (usage?.cost !== undefined) cost = usage.cost;
        for (const choice of choices) {
          if (choice.finish_reason) finish = choice.finish_reason;
          const delta = choice.delta;
          if (delta?.content) {
            text += delta.content;
            onText(delta.content);
          }
          for (const call of delta?.tool_calls ?? []) {
            const target = (calls[call.index] ??= { id: "", name: "", arguments: "" });
            if (call.id) target.id = call.id;
            if (call.function?.name) target.name += call.function.name;
            if (call.function?.arguments) target.arguments += call.function.arguments;
          }
        }
      };
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handle);
      }
      handle(buffer);

      return {
        text,
        cost,
        toolCalls: calls
          .filter(Boolean)
          .map((call, index) => ({ id: call.id || `call_${index}`, name: call.name, input: parseArguments(call.arguments) })),
        complete: finish === "stop" || finish === "tool_calls",
      };
    },
  };
}

function toAnthropicMessages(messages: ModelMessage[]): Anthropic.MessageParam[] {
  return messages.map((message): Anthropic.MessageParam => {
    if (message.role === "user") return { role: "user", content: message.text };
    if (message.role === "tool") {
      return {
        role: "user",
        content: message.results.map((result) => ({
          type: "tool_result" as const,
          tool_use_id: result.id,
          content: result.content,
        })),
      };
    }
    if (message.raw) return { role: "assistant", content: message.raw as Anthropic.ContentBlockParam[] };
    return {
      role: "assistant",
      content: [
        ...(message.text ? [{ type: "text" as const, text: message.text }] : []),
        ...message.toolCalls.map((call) => ({
          type: "tool_use" as const,
          id: call.id,
          name: call.name,
          input: call.input,
        })),
      ],
    };
  });
}

function anthropic(apiKey: string, model: string, { fetchFn }: ChatModelOptions): ChatModel {
  const prices = getAnthropicPrices(model);
  const client = new Anthropic({ apiKey, authToken: null, maxRetries: 2, timeout: 120_000, fetch: fetchFn });
  return {
    name: "Anthropic",
    async complete(request, onText) {
      try {
        const stream = client.messages.stream({
          model,
          max_tokens: MAX_TOKENS,
          system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
          messages: toAnthropicMessages(request.messages),
          tools: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
            // Inputs are checked with Zod before any tool runs.
            eager_input_streaming: true,
          })),
          output_config: { effort: "low" },
        });
        stream.on("text", (delta) => onText(delta));
        const message = await stream.finalMessage();
        const { usage } = message;
        return {
          text: message.content.map((block) => (block.type === "text" ? block.text : "")).join(""),
          toolCalls: message.content.flatMap((block) =>
            block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
          ),
          cost: getCost(
            {
              input: usage.input_tokens,
              output: usage.output_tokens,
              cacheRead: usage.cache_read_input_tokens ?? 0,
              cacheWrite: usage.cache_creation_input_tokens ?? 0,
            },
            prices,
          ),
          complete: message.stop_reason === "end_turn" || message.stop_reason === "tool_use",
          raw: message.content,
        };
      } catch (error) {
        if (error instanceof Anthropic.AuthenticationError) throw new ProviderError("Anthropic refused the API key");
        if (error instanceof Anthropic.RateLimitError) {
          throw new ProviderError("Anthropic's rate limit was reached. Try again in a minute");
        }
        if (error instanceof Anthropic.APIConnectionError) throw new ProviderError("Anthropic couldn't be reached");
        if (error instanceof Anthropic.APIError) throw new ProviderError(`Anthropic answered with an error: ${error.message}`);
        throw error;
      }
    },
  };
}
