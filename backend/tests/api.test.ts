import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildServer } from '../src/api/server.js';
import { loadConfig } from '../src/config.js';
import { Orchestrator } from '../src/core/orchestrator.js';
import { FakeLlmClient } from '../src/llm/fake.js';
import type { TestRunner } from '../src/sandbox/runner.js';
import { SqliteStore } from '../src/store/sqlite.js';
import type { RunEvent } from '../src/types.js';

function setupApiEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-api-'));
  const demoTasksDir = path.join(root, 'demo-tasks');
  const starterDir = path.join(demoTasksDir, 'slugify', 'starter');
  fs.mkdirSync(path.join(starterDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(starterDir, 'tests', 'acceptance'), { recursive: true });
  fs.writeFileSync(path.join(demoTasksDir, 'slugify', 'spec.md'), '# Slugify\n\nImplement slugify.\n');
  fs.writeFileSync(path.join(starterDir, 'src', 'slugify.js'), 'export function slugify() { return ""; }\n');
  fs.writeFileSync(path.join(starterDir, 'tests', 'acceptance', 'slugify.test.js'), '// acceptance\n');

  const config = loadConfig({
    demoTasksDir,
    runsDir: path.join(root, 'runs'),
    dbPath: path.join(root, 'devcrew.sqlite'),
    port: 0,
  });
  const store = new SqliteStore(config.dbPath);
  const runner: TestRunner = {
    async runTests() {
      return { passed: true, exitCode: 0, output: 'all pass', timedOut: false, durationMs: 5 };
    },
  };
  return { root, config, store, runner };
}

function parseSseData(body: string): RunEvent[] {
  return body
    .split('\n\n')
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => line !== undefined)
    .map((line) => JSON.parse(line.slice('data: '.length)) as RunEvent);
}

test('API serves tasks, runs live flow, replays events over SSE without duplicates, and merges on approve', async () => {
  const { root, config, store, runner } = setupApiEnv();
  const llm = new FakeLlmClient([
    { content: JSON.stringify({ plan: ['Implement slugify'] }) },
    { content: 'no extra tests' },
    {
      toolCalls: [
        {
          name: 'write_file',
          arguments: {
            path: 'src/slugify.js',
            content: 'export function slugify(text) { return String(text).toLowerCase(); }\n',
          },
        },
      ],
    },
    { content: 'implemented' },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ summary: 'clean' }) },
  ]);
  const orchestrator = new Orchestrator({ config, store, llm, testRunner: runner, replayDelayMs: 0 });
  const app = await buildServer({ config, store, orchestrator });

  try {
    const tasksRes = await app.inject({ method: 'GET', url: '/tasks' });
    assert.equal(tasksRes.statusCode, 200);
    const tasks = tasksRes.json() as Array<{ id: string; title: string; spec: string }>;
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0]?.id, 'slugify');

    const startRes = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'live' },
    });
    assert.equal(startRes.statusCode, 201);
    const { runId } = startRes.json() as { runId: string };
    await orchestrator.waitForRun(runId);

    const runRes = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    assert.equal(runRes.statusCode, 200);
    const run = runRes.json() as { status: string; mode: string; diff: string; plan: string[] };
    assert.equal(run.status, 'awaiting_approval');
    assert.equal(run.mode, 'live');
    assert.match(run.diff, /toLowerCase/);
    assert.deepEqual(run.plan, ['Implement slugify']);

    // Verify SSE stream over real HTTP so hijacked response works end-to-end
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const controller = new AbortController();
    const ssePromise = fetch(`${address}/runs/${runId}/events`, { signal: controller.signal }).then(async (res) => {
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
      assert.ok(res.body);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const { value } = await reader.read();
      controller.abort();
      return decoder.decode(value);
    });
    const rawSse = await ssePromise;
    const events = parseSseData(rawSse);
    assert.ok(events.length > 0);
    const seqs = events.map((e) => e.seq);
    assert.deepEqual(
      seqs,
      seqs.map((_, i) => i + 1),
    );

    // Reconnect with Last-Event-ID replays only newer events (no duplicates)
    const lastId = events[1]?.seq ?? 1;
    const controller2 = new AbortController();
    const reconnectRaw = await fetch(`${address}/runs/${runId}/events`, {
      headers: { 'last-event-id': String(lastId) },
      signal: controller2.signal,
    }).then(async (res) => {
      assert.ok(res.body);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const { value } = await reader.read();
      controller2.abort();
      return decoder.decode(value);
    });
    const reconnectedEvents = parseSseData(reconnectRaw);
    assert.ok(reconnectedEvents.every((e) => e.seq > lastId));

    // Replay mode creates a saved replay run with identical event sequence
    const replayRes = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'replay' },
    });
    assert.equal(replayRes.statusCode, 201);
    const { runId: replayRunId } = replayRes.json() as { runId: string };
    await orchestrator.waitForRun(replayRunId);
    const replayGet = await app.inject({ method: 'GET', url: `/runs/${replayRunId}` });
    assert.equal((replayGet.json() as { mode: string }).mode, 'replay');
    assert.equal(store.getEvents(replayRunId).length, store.getEvents(runId).length);

    // Approve merges the live run
    const approveRes = await app.inject({ method: 'POST', url: `/runs/${runId}/approve` });
    assert.equal(approveRes.statusCode, 200);
    assert.equal((approveRes.json() as { status: string }).status, 'merged');
  } finally {
    await app.close();
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
