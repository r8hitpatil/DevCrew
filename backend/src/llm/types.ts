export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  readonly id?: string;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>>;
}

export interface ChatMessage {
  readonly role: ChatRole;
  readonly content: string;
  readonly toolCalls?: readonly ToolCall[];
  readonly toolName?: string;
}

export interface ToolParameterProperty {
  readonly type: 'string' | 'number' | 'boolean';
  readonly description: string;
}

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: {
    readonly type: 'object';
    readonly properties: Readonly<Record<string, ToolParameterProperty>>;
    readonly required: readonly string[];
  };
}

export interface LlmRequest {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly ToolDefinition[];
  readonly think: boolean;
  readonly numCtx: number;
  readonly onToken?: (token: string) => void;
  readonly onThinkingToken?: (token: string) => void;
  readonly signal?: AbortSignal;
}

export interface LlmUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly tokensPerSecond: number;
}

export interface LlmResponse {
  readonly content: string;
  readonly thinking: string;
  readonly toolCalls: readonly ToolCall[];
  readonly usage: LlmUsage;
}

export interface LlmClient {
  chat(request: LlmRequest): Promise<LlmResponse>;
}
