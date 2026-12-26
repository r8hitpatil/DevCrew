import type { ChatMessage, LlmClient } from '../llm/types.js';
import {
  executeFileTool,
  getToolDefinitions,
  type FileToolPermissions,
} from '../tools/file-tools.js';

export interface AgentLoopInput {
  readonly llm: LlmClient;
  readonly model: string;
  readonly numCtx: number;
  readonly think: boolean;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly workspaceDir: string;
  readonly permissions: FileToolPermissions;
  readonly maxToolSteps: number;
  readonly onToolCalled?: (toolName: string, filePath: string) => void;
  readonly signal?: AbortSignal;
}

export interface AgentLoopResult {
  readonly content: string;
  readonly thinking: string;
  readonly toolStepsUsed: number;
  readonly totalTokens: number;
  readonly tokensPerSecond: number;
  readonly hitStepLimit: boolean;
}

export async function runAgentLoop(input: AgentLoopInput): Promise<AgentLoopResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: input.systemPrompt },
    { role: 'user', content: input.userPrompt },
  ];
  const tools = getToolDefinitions(input.permissions.allowedTools);

  let toolStepsUsed = 0;
  let totalTokens = 0;
  let weightedTpsSum = 0;
  let completionTokensSum = 0;
  let lastContent = '';
  let lastThinking = '';

  while (true) {
    const llmRequest = {
      model: input.model,
      messages,
      tools,
      think: input.think,
      numCtx: input.numCtx,
      ...(input.signal ? { signal: input.signal } : {}),
    };

    const response = await input.llm.chat(llmRequest);
    lastContent = response.content;
    lastThinking = response.thinking;
    totalTokens += response.usage.totalTokens;
    if (response.usage.completionTokens > 0) {
      completionTokensSum += response.usage.completionTokens;
      weightedTpsSum += response.usage.tokensPerSecond * response.usage.completionTokens;
    }

    if (response.toolCalls.length === 0) {
      const tokensPerSecond =
        completionTokensSum > 0 ? Number((weightedTpsSum / completionTokensSum).toFixed(2)) : 0;
      return {
        content: lastContent,
        thinking: lastThinking,
        toolStepsUsed,
        totalTokens,
        tokensPerSecond,
        hitStepLimit: false,
      };
    }

    messages.push({
      role: 'assistant',
      content: response.content,
      toolCalls: response.toolCalls,
    });

    for (const call of response.toolCalls) {
      if (toolStepsUsed >= input.maxToolSteps) {
        const tokensPerSecond =
          completionTokensSum > 0 ? Number((weightedTpsSum / completionTokensSum).toFixed(2)) : 0;
        return {
          content: lastContent,
          thinking: lastThinking,
          toolStepsUsed,
          totalTokens,
          tokensPerSecond,
          hitStepLimit: true,
        };
      }

      toolStepsUsed += 1;
      const result = executeFileTool(input.workspaceDir, call, input.permissions);
      input.onToolCalled?.(call.name, result.path);

      messages.push({
        role: 'tool',
        toolName: call.name,
        content: result.output,
      });
    }
  }
}
