import { z } from 'zod';
import type {
  ChatMessage,
  LlmClient,
  LlmRequest,
  LlmResponse,
  ToolCall,
  ToolDefinition,
} from './types.js';

const ollamaToolCallSchema = z.object({
  id: z.string().optional(),
  function: z.object({
    name: z.string(),
    arguments: z.union([z.record(z.string(), z.unknown()), z.string()]),
  }),
});

const ollamaChunkSchema = z.object({
  message: z
    .object({
      role: z.string().optional(),
      content: z.string().optional(),
      thinking: z.string().optional(),
      tool_calls: z.array(ollamaToolCallSchema).optional(),
    })
    .optional(),
  done: z.boolean().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
  eval_duration: z.number().optional(),
  error: z.string().optional(),
});

interface OllamaMessagePayload {
  readonly role: ChatMessage['role'];
  readonly content: string;
  readonly tool_calls?: ReadonlyArray<{
    readonly function: {
      readonly name: string;
      readonly arguments: Readonly<Record<string, unknown>>;
    };
  }>;
  readonly tool_name?: string;
}

function serializeMessage(message: ChatMessage): OllamaMessagePayload {
  const base: OllamaMessagePayload = {
    role: message.role,
    content: message.content,
  };
  if (message.toolCalls && message.toolCalls.length > 0) {
    return {
      ...base,
      tool_calls: message.toolCalls.map((call) => ({
        function: {
          name: call.name,
          arguments: call.arguments,
        },
      })),
    };
  }
  if (message.toolName !== undefined) {
    return {
      ...base,
      tool_name: message.toolName,
    };
  }
  return base;
}

function serializeTool(tool: ToolDefinition) {
  return {
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}

function parseToolArguments(raw: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof raw !== 'string') {
    return raw;
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Ollama tool call arguments JSON must be an object');
  }
  return parsed as Record<string, unknown>;
}

export class OllamaClient implements LlmClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  async chat(request: LlmRequest): Promise<LlmResponse> {
    const startMs = Date.now();
    const fetchInit: RequestInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: request.model,
        messages: request.messages.map(serializeMessage),
        tools: request.tools.map(serializeTool),
        stream: true,
        think: request.think,
        options: {
          num_ctx: request.numCtx,
        },
      }),
    };
    if (request.signal) {
      fetchInit.signal = request.signal;
    }

    const response = await this.fetchImpl(`${this.baseUrl}/api/chat`, fetchInit);

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Ollama API error ${response.status}: ${errorBody}`);
    }
    if (!response.body) {
      throw new Error('Ollama API returned an empty response body');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let thinking = '';
    const toolCalls: ToolCall[] = [];
    let promptTokens = 0;
    let completionTokens = 0;
    let evalDurationNs = 0;

    const processLine = (line: string): void => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const json: unknown = JSON.parse(trimmed);
      const chunk = ollamaChunkSchema.parse(json);

      if (chunk.error) {
        throw new Error(`Ollama stream error: ${chunk.error}`);
      }

      if (chunk.message?.thinking) {
        thinking += chunk.message.thinking;
        request.onThinkingToken?.(chunk.message.thinking);
      }

      if (chunk.message?.content) {
        content += chunk.message.content;
        request.onToken?.(chunk.message.content);
      }

      if (chunk.message?.tool_calls) {
        for (const call of chunk.message.tool_calls) {
          const parsedCall: ToolCall = call.id
            ? {
                id: call.id,
                name: call.function.name,
                arguments: parseToolArguments(call.function.arguments),
              }
            : {
                name: call.function.name,
                arguments: parseToolArguments(call.function.arguments),
              };
          toolCalls.push(parsedCall);
        }
      }

      if (chunk.done) {
        promptTokens = chunk.prompt_eval_count ?? promptTokens;
        completionTokens = chunk.eval_count ?? completionTokens;
        evalDurationNs = chunk.eval_duration ?? evalDurationNs;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processLine(buffer);
    }

    const elapsedSeconds = evalDurationNs > 0 ? evalDurationNs / 1e9 : Math.max((Date.now() - startMs) / 1000, 0.001);
    const tokensPerSecond = completionTokens > 0 ? Number((completionTokens / elapsedSeconds).toFixed(2)) : 0;

    return {
      content,
      thinking,
      toolCalls,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        tokensPerSecond,
      },
    };
  }
}
