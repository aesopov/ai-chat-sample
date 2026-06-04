import {
  type ChatModelAdapter,
  type ThreadMessageLike,
  type Tool,
} from "@assistant-ui/react";
import { OpenAI } from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionChunk,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { requestHumanInput } from "./human-input-store";

const systemMessage = {
  role: "system" as const,
  content:
    "You are a trading AI assistant. Be concise, risk-aware, and action-oriented. Use tools for prices, order actions, strategy planning, and all arithmetic. Never perform calculations mentally in plain text.",
};

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[];

type JsonObject = {
  [key: string]: JsonValue;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }

  if (!isRecord(value)) {
    return false;
  }

  return Object.values(value).every(isJsonValue);
}

function isJsonObject(value: unknown): value is JsonObject {
  return isRecord(value) && Object.values(value).every(isJsonValue);
}

function createToolFallbackSummary(
  toolParts: Array<{
    type: "tool-call";
    toolName: string;
    toolCallId: string;
    args: JsonObject;
    argsText: string;
    result: unknown;
    isError?: boolean;
  }>,
): string | null {
  if (toolParts.length === 0) return null;

  for (let index = toolParts.length - 1; index >= 0; index -= 1) {
    const part = toolParts[index];
    if (!part || !isRecord(part.result)) continue;

    if (part.toolName === "place_order") {
      const ok = Boolean(part.result.ok);
      const status = String(part.result.status ?? "unknown").toUpperCase();
      const side = String(part.result.side ?? "").toUpperCase();
      const quantity = Number(part.result.quantity ?? 0);
      const symbol = String(part.result.symbol ?? "").toUpperCase();
      const filledPrice = Number(part.result.filledPrice ?? NaN);
      const orderId = String(part.result.orderId ?? "");

      if (ok && symbol && quantity > 0) {
        const priceText = Number.isFinite(filledPrice)
          ? ` @ ${filledPrice.toFixed(4)}`
          : "";
        const idText = orderId ? ` (id: ${orderId})` : "";
        return `ORDER ${status}: ${side} ${quantity} ${symbol}${priceText}${idText}.`;
      }

      const errorText = String(part.result.error ?? "order failed");
      return `ORDER ERROR: ${errorText}.`;
    }

    if (part.toolName === "plan_strategy") {
      const mode = String(part.result.mode ?? "general");
      const symbol = String(part.result.symbol ?? "").toUpperCase();
      const ok = Boolean(part.result.ok);
      if (ok) {
        return `STRATEGY PLAN READY: ${symbol || "SYMBOL"} (${mode}).`;
      }

      const errorText = String(part.result.error ?? "strategy planning failed");
      return `STRATEGY PLAN ERROR: ${errorText}.`;
    }
  }

  return null;
}

function hasToJSONSchemaMethod(
  schema: unknown,
): schema is { toJSONSchema: () => Record<string, unknown> } {
  return (
    typeof schema === "object" &&
    schema !== null &&
    "toJSONSchema" in schema &&
    typeof (schema as { toJSONSchema?: unknown }).toJSONSchema === "function"
  );
}

function hasToJSONMethod(
  schema: unknown,
): schema is { toJSON: () => Record<string, unknown> } {
  return (
    typeof schema === "object" &&
    schema !== null &&
    "toJSON" in schema &&
    typeof (schema as { toJSON?: unknown }).toJSON === "function"
  );
}

function toJSONSchema(schema: unknown): Record<string, unknown> {
  if (hasToJSONSchemaMethod(schema)) {
    return schema.toJSONSchema();
  }

  if (hasToJSONMethod(schema)) {
    return schema.toJSON();
  }

  return schema as Record<string, unknown>;
}

function toOpenAITools(
  tools: Record<string, Tool> | undefined,
): ChatCompletionTool[] {
  if (!tools) return [];

  return Object.entries(tools)
    .filter(
      ([, tool]) =>
        !tool.disabled && tool.type !== "backend" && tool.parameters,
    )
    .map(([name, tool]) => ({
      type: "function" as const,
      function: {
        name,
        ...(tool.description ? { description: tool.description } : {}),
        parameters: toJSONSchema(tool.parameters),
      },
    }));
}

function convertToOpenAIMessages(
  messages: readonly ThreadMessageLike[],
): ChatCompletionMessageParam[] {
  const output: ChatCompletionMessageParam[] = [];

  for (const message of messages) {
    const role =
      message.role === "assistant"
        ? "assistant"
        : message.role === "system"
          ? "system"
          : "user";
    const textContent =
      typeof message.content === "string"
        ? message.content
        : message.content
            .map((part) => {
              if (!isRecord(part)) return "";
              if (part.type === "text") return String(part.text ?? "");
              if (part.type === "reasoning") return String(part.text ?? "");
              return "";
            })
            .join("")
            .trim();

    if (role === "assistant") {
      const toolCallParts = Array.isArray(message.content)
        ? message.content.filter(
            (part) => isRecord(part) && part.type === "tool-call",
          )
        : [];

      const respondedToolCallParts = toolCallParts.filter((part) => {
        const hasModelContent =
          Array.isArray(part.modelContent) && part.modelContent.length > 0;
        const hasResult = "result" in part && part.result !== undefined;
        return hasModelContent || hasResult;
      });

      const toolCalls = respondedToolCallParts
        .map((part) => {
          const toolCallId = String(part.toolCallId ?? "");
          return {
            id: toolCallId,
            type: "function" as const,
            function: {
              name: String(part.toolName ?? ""),
              arguments: JSON.stringify(part.args ?? {}),
            },
          };
        })
        .filter(
          (toolCall) =>
            toolCall.id.length > 0 && toolCall.function.name.length > 0,
        );

      output.push({
        role,
        ...(toolCalls.length > 0
          ? {
              content: textContent || null,
              tool_calls: toolCalls,
            }
          : {
              content: textContent || "",
            }),
      });

      // OpenAI-compatible history requires a tool message for each prior tool call.
      for (const part of respondedToolCallParts) {
        const toolCallId = String(part.toolCallId ?? "");
        if (!toolCallId) continue;

        const hasModelContent =
          Array.isArray(part.modelContent) && part.modelContent.length > 0;
        const hasResult = "result" in part && part.result !== undefined;
        if (!hasModelContent && !hasResult) continue;

        const toolContent = hasModelContent
          ? part.modelContent
              .map((item: unknown) => {
                if (!isRecord(item) || item.type !== "text") return "";
                return String(item.text ?? "");
              })
              .join("\n")
          : JSON.stringify(part.result ?? null);

        output.push({
          role: "tool",
          tool_call_id: toolCallId,
          content: toolContent,
        });
      }

      continue;
    }

    output.push({
      role,
      content: textContent || "",
    });
  }

  return output;
}

type StreamState = {
  text: string;
  finishReason: string | null;
  toolCallsMap: Map<
    string,
    {
      type: "tool-call";
      toolName: string;
      toolCallId: string;
      args: JsonObject;
      argsText: string;
    }
  >;
};

function createEmptyStreamState(): StreamState {
  return {
    text: "",
    finishReason: null,
    toolCallsMap: new Map(),
  };
}

async function collectStream(
  stream: AsyncIterable<ChatCompletionChunk>,
): Promise<StreamState> {
  const state = createEmptyStreamState();
  const toolArgsTextMap = new Map<string, string>();
  const toolNameTextMap = new Map<string, string>();

  for await (const chunk of stream) {
    state.finishReason = chunk.choices[0]?.finish_reason ?? state.finishReason;
    state.text += chunk.choices[0]?.delta?.content ?? "";

    for (const toolCall of chunk.choices[0]?.delta?.tool_calls ?? []) {
      const key = `tool-${toolCall.index ?? 0}`;
      const previous = state.toolCallsMap.get(key);

      const previousNameText = toolNameTextMap.get(key) ?? "";
      const mergedNameText = previousNameText + (toolCall.function?.name ?? "");
      toolNameTextMap.set(key, mergedNameText);

      const previousArgsText = toolArgsTextMap.get(key) ?? "";
      const mergedArgsText = previousArgsText + (toolCall.function?.arguments ?? "");
      toolArgsTextMap.set(key, mergedArgsText);

      let parsedArgs: JsonObject = previous?.args ?? {};
      try {
        if (mergedArgsText.trim()) {
          const parsed = JSON.parse(mergedArgsText) as unknown;
          if (isJsonObject(parsed)) {
            parsedArgs = parsed;
          }
        }
      } catch {
        // Tool args are streamed in chunks and may be invalid JSON until the final delta.
      }

      state.toolCallsMap.set(key, {
        type: "tool-call",
        toolName: mergedNameText || previous?.toolName || "tool",
        toolCallId: toolCall.id ?? previous?.toolCallId ?? key,
        args: parsedArgs,
        argsText: mergedArgsText,
      });
    }
  }

  return state;
}

const openai = new OpenAI({
  apiKey: "sk-e4282bb6a252416dae94494adc666ce7",
  baseURL: "https://api.deepseek.com",
  dangerouslyAllowBrowser: true,
});

export const MyModelAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal, context }) {
    const tools = toOpenAITools(context.tools);
    const historyMessages: ChatCompletionMessageParam[] = [
      systemMessage,
      ...convertToOpenAIMessages(messages),
    ];
    const renderedParts: Array<
      | { type: "text"; text: string }
      | {
          type: "tool-call";
          toolName: string;
          toolCallId: string;
          args: JsonObject;
          argsText: string;
          result: unknown;
          isError?: boolean;
        }
    > = [];

    const maxToolRounds = 5;

    for (let round = 0; round < maxToolRounds; round += 1) {
      const stream = await openai.chat.completions.create({
        model: "deepseek-chat",
        messages: historyMessages,
        ...(tools.length > 0 ? { tools } : {}),
        stream: true,
      });

      const state = await collectStream(stream);
      if (state.text.trim()) {
        renderedParts.push({ type: "text", text: state.text });
      }

      const hasToolCalls =
        state.finishReason === "tool_calls" && state.toolCallsMap.size > 0;

      if (!hasToolCalls) {
        if (!state.text.trim()) {
          const fallbackText = createToolFallbackSummary(
            renderedParts.filter(
              (part): part is {
                type: "tool-call";
                toolName: string;
                toolCallId: string;
                args: JsonObject;
                argsText: string;
                result: unknown;
                isError?: boolean;
              } => part.type === "tool-call",
            ),
          );
          if (fallbackText) {
            renderedParts.push({ type: "text", text: fallbackText });
          }
        }

        if (renderedParts.length === 0) {
          renderedParts.push({
            type: "text",
            text: "No response generated.",
          });
        }

        yield { content: renderedParts };
        return;
      }

      const assistantToolCalls = Array.from(state.toolCallsMap.values()).map(
        (part) => ({
          id: part.toolCallId,
          type: "function" as const,
          function: {
            name: part.toolName,
            arguments: part.argsText || JSON.stringify(part.args),
          },
        }),
      );

      const toolResultMessages: ChatCompletionMessageParam[] = [];
      const toolPartsWithResult: Array<{
        type: "tool-call";
        toolName: string;
        toolCallId: string;
        args: JsonObject;
        argsText: string;
        result: unknown;
        isError?: boolean;
      }> = [];

      const registeredTools = context.tools as Record<string, Tool> | undefined;
      for (const part of Array.from(state.toolCallsMap.values())) {
        const tool = registeredTools?.[part.toolName];
        let result: unknown;
        let isError = false;

        if (!tool || typeof tool.execute !== "function") {
          result = {
            error: `Tool '${part.toolName}' is not registered or not executable.`,
          };
          isError = true;
        } else {
          try {
            result = await tool.execute(part.args, {
              toolCallId: part.toolCallId,
              abortSignal,
              human: async (request) =>
                requestHumanInput(part.toolCallId, request, abortSignal),
            });
          } catch (error) {
            result = {
              error:
                error instanceof Error
                  ? error.message
                  : "Tool execution failed.",
            };
            isError = true;
          }
        }

        const toolPart = {
          ...part,
          result,
          ...(isError ? { isError: true } : {}),
        };
        toolPartsWithResult.push(toolPart);
        renderedParts.push(toolPart);

        const toolContent =
          typeof result === "string" ? result : JSON.stringify(result ?? null);
        toolResultMessages.push({
          role: "tool",
          tool_call_id: part.toolCallId,
          content: toolContent,
        });
      }

      historyMessages.push({
        role: "assistant",
        content: state.text || null,
        tool_calls: assistantToolCalls,
      });
      historyMessages.push(...toolResultMessages);

      yield { content: renderedParts };
    }

    yield {
      content: [
        ...renderedParts,
        {
          type: "text" as const,
          text: "Stopped after maximum tool rounds. Please refine the request.",
        },
      ],
    };
  },
};
