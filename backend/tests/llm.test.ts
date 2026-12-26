import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeLlmClient } from '../src/llm/fake.js';
import { OllamaClient } from '../src/llm/ollama.js';

function createNdjsonStream(lines: readonly unknown[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      }
      controller.close();
    },
  });
}

test('FakeLlmClient returns scripted replies and streams tokens', async () => {
  const fake = new FakeLlmClient([
    {
      thinking: 'Plan first',
      content: 'Hello world',
      toolCalls: [{ name: 'list_files', arguments: { path: '.' } }],
      promptTokens: 12,
      completionTokens: 8,
      tokensPerSecond: 40,
    },
  ]);

  const tokens: string[] = [];
  const thinkingTokens: string[] = [];

  const result = await fake.chat({
    model: 'qwen3.5:4b',
    messages: [{ role: 'user', content: 'Hi' }],
    tools: [],
    think: true,
    numCtx: 16384,
    onToken: (t) => tokens.push(t),
    onThinkingToken: (t) => thinkingTokens.push(t),
  });

  assert.equal(result.content, 'Hello world');
  assert.equal(result.thinking, 'Plan first');
  assert.deepEqual(tokens, ['Hello world']);
  assert.deepEqual(thinkingTokens, ['Plan first']);
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0]?.name, 'list_files');
  assert.deepEqual(result.usage, {
    promptTokens: 12,
    completionTokens: 8,
    totalTokens: 20,
    tokensPerSecond: 40,
  });
  assert.equal(fake.requests.length, 1);
});

test('OllamaClient parses streaming chunks, tool calls, and usage stats', async () => {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const body = createNdjsonStream([
      { message: { thinking: 'checking...' } },
      { message: { content: 'Done ' } },
      { message: { content: 'now.' } },
      {
        message: {
          tool_calls: [
            {
              function: {
                name: 'read_file',
                arguments: { path: 'src/slugify.js' },
              },
            },
          ],
        },
      },
      {
        done: true,
        prompt_eval_count: 100,
        eval_count: 50,
        eval_duration: 2_000_000_000,
      },
    ]);
    return new Response(body, { status: 200 });
  };

  const client = new OllamaClient('http://localhost:11434/', mockFetch);
  const streamed: string[] = [];

  const response = await client.chat({
    model: 'qwen3.5:4b',
    messages: [{ role: 'user', content: 'Read slugify' }],
    tools: [
      {
        name: 'read_file',
        description: 'Read a file',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Relative path' } },
          required: ['path'],
        },
      },
    ],
    think: false,
    numCtx: 16384,
    onToken: (token) => streamed.push(token),
  });

  assert.equal(capturedUrl, 'http://localhost:11434/api/chat');
  assert.equal(capturedBody.think, false);
  assert.equal(capturedBody.stream, true);
  assert.deepEqual(capturedBody.options, { num_ctx: 16384 });
  assert.equal(response.thinking, 'checking...');
  assert.equal(response.content, 'Done now.');
  assert.deepEqual(streamed, ['Done ', 'now.']);
  assert.deepEqual(response.toolCalls, [
    { name: 'read_file', arguments: { path: 'src/slugify.js' } },
  ]);
  assert.deepEqual(response.usage, {
    promptTokens: 100,
    completionTokens: 50,
    totalTokens: 150,
    tokensPerSecond: 25,
  });
});

test('OllamaClient throws on non-OK response', async () => {
  const mockFetch: typeof fetch = async () => new Response('model not found', { status: 404 });
  const client = new OllamaClient('http://localhost:11434', mockFetch);

  await assert.rejects(
    () =>
      client.chat({
        model: 'missing',
        messages: [{ role: 'user', content: 'test' }],
        tools: [],
        think: false,
        numCtx: 16384,
      }),
    /Ollama API error 404: model not found/,
  );
});
