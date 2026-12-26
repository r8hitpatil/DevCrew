import type { LlmClient, LlmRequest, LlmResponse, ToolCall } from './types.js';

export interface ScriptedReply {
  readonly content?: string;
  readonly thinking?: string;
  readonly toolCalls?: readonly ToolCall[];
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly tokensPerSecond?: number;
}

export class FakeLlmClient implements LlmClient {
  private readonly queue: ScriptedReply[];
  public readonly requests: LlmRequest[] = [];

  constructor(replies: readonly ScriptedReply[]) {
    this.queue = [...replies];
  }

  enqueue(...replies: ScriptedReply[]): void {
    this.queue.push(...replies);
  }

  async chat(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    const reply = this.queue.shift();
    if (!reply) {
      throw new Error(`FakeLlmClient ran out of scripted replies after ${this.requests.length} call(s)`);
    }

    const thinking = reply.thinking ?? '';
    const content = reply.content ?? '';
    if (thinking && request.onThinkingToken) {
      request.onThinkingToken(thinking);
    }
    if (content && request.onToken) {
      request.onToken(content);
    }

    const promptTokens = reply.promptTokens ?? 20;
    const completionTokens = reply.completionTokens ?? Math.max(1, Math.ceil((content.length + thinking.length) / 4));
    const tokensPerSecond = reply.tokensPerSecond ?? 50;

    return {
      content,
      thinking,
      toolCalls: reply.toolCalls ?? [],
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        tokensPerSecond,
      },
    };
  }
}
