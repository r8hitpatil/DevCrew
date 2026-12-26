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
import type { RunSummary } from '../src/types.js';

function setupEnv(runner: TestRunner) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-history-'));
  const demoTasksDir = path.join(root, 'demo-tasks');
  const slugifyStarter = path.join(demoTasksDir, 'slugify', 'starter');
  fs.mkdirSync(path.join(slugifyStarter, 'src'), { recursive: true });
  fs.mkdirSync(path.join(slugifyStarter, 'tests', 'acceptance'), { recursive: true });
  fs.writeFileSync(path.join(demoTasksDir, 'slugify', 'spec.md'), '# Slugify\n\nImplement slugify.\n');
  fs.writeFileSync(path.join(slugifyStarter, 'src', 'slugify.js'), 'export function slugify() { return ""; }\n');
  fs.writeFileSync(path.join(slugifyStarter, 'tests', 'acceptance', 'slugify.test.js'), '// acceptance\n');

  const otherStarter = path.join(demoTasksDir, 'other', 'starter');
  fs.mkdirSync(path.join(otherStarter, 'src'), { recursive: true });
  fs.mkdirSync(path.join(otherStarter, 'tests', 'acceptance'), { recursive: true });
  fs.writeFileSync(path.join(demoTasksDir, 'other', 'spec.md'), '# Other\n\nAnother task.\n');
  fs.writeFileSync(path.join(otherStarter, 'src', 'index.js'), 'export function other() { return 1; }\n');
  fs.writeFileSync(path.join(otherStarter, 'tests', 'acceptance', 'other.test.js'), '// acceptance\n');

  const config = loadConfig({
    demoTasksDir,
    runsDir: path.join(root, 'runs'),
    dbPath: path.join(root, 'devcrew.sqlite'),
    port: 0,
  });
  const store = new SqliteStore(config.dbPath);
  return { root, config, store, runner };
}

function makeRunReplies(label: string) {
  return [
    { content: JSON.stringify({ plan: [`Plan ${label}`] }) },
    { content: 'no extra tests' },
    {
      toolCalls: [
        {
          name: 'write_file',
          arguments: {
            path: 'src/slugify.js',
            content: `export function slugify(text) { return String(text).toLowerCase(); } // ${label}\n`,
          },
        },
      ],
    },
    { content: `implemented ${label}` },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ summary: `clean ${label}` }) },
  ];
}

test('GET /runs returns newest first with failedTestRuns count', async () => {
  let attempt = 0;
  const runner: TestRunner = {
    async runTests() {
      attempt += 1;
      // First run fails once then passes; second run passes first time
      if (attempt === 1) {
        return { passed: false, exitCode: 1, output: 'fail 1', timedOut: false, durationMs: 5 };
      }
      return { passed: true, exitCode: 0, output: 'pass', timedOut: false, durationMs: 5 };
    },
  };

  const { root, config, store } = setupEnv(runner);
  const llm = new FakeLlmClient([
    // Run 1: plan, test_writer, coder attempt 1 (fails), coder attempt 2 (passes), 3 hunters, lead_review
    { content: JSON.stringify({ plan: ['Plan 1'] }) },
    { content: 'no extra tests' },
    {
      toolCalls: [
        { name: 'write_file', arguments: { path: 'src/slugify.js', content: 'export function slugify() { return "bad"; }\n' } },
      ],
    },
    { content: 'attempt 1' },
    {
      toolCalls: [
        { name: 'write_file', arguments: { path: 'src/slugify.js', content: 'export function slugify(t) { return String(t).toLowerCase(); }\n' } },
      ],
    },
    { content: 'attempt 2' },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ findings: [] }) },
    { content: JSON.stringify({ summary: 'clean 1' }) },
    // Run 2: passes first time
    ...makeRunReplies('2'),
  ]);
  const orchestrator = new Orchestrator({ config, store, llm, testRunner: runner, replayDelayMs: 0 });
  const app = await buildServer({ config, store, orchestrator });

  try {
    const r1 = await app.inject({ method: 'POST', url: '/runs', payload: { taskId: 'slugify', mode: 'live' } });
    assert.equal(r1.statusCode, 201);
    const { runId: runId1 } = r1.json() as { runId: string };
    await orchestrator.waitForRun(runId1);

    await new Promise((resolve) => setTimeout(resolve, 15));

    const r2 = await app.inject({ method: 'POST', url: '/runs', payload: { taskId: 'slugify', mode: 'live' } });
    assert.equal(r2.statusCode, 201);
    const { runId: runId2 } = r2.json() as { runId: string };
    await orchestrator.waitForRun(runId2);

    const listRes = await app.inject({ method: 'GET', url: '/runs' });
    assert.equal(listRes.statusCode, 200);
    const runs = listRes.json() as RunSummary[];
    assert.equal(runs.length, 2);
    assert.equal(runs[0]?.id, runId2);
    assert.equal(runs[0]?.failedTestRuns, 0);
    assert.equal(runs[1]?.id, runId1);
    assert.equal(runs[1]?.failedTestRuns, 1);
  } finally {
    await app.close();
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('POST /runs replay supports sourceRunId, defaults to latest, and validates 400/404/409', async () => {
  const runner: TestRunner = {
    async runTests() {
      return { passed: true, exitCode: 0, output: 'pass', timedOut: false, durationMs: 5 };
    },
  };
  const { root, config, store } = setupEnv(runner);
  const llm = new FakeLlmClient([...makeRunReplies('older'), ...makeRunReplies('newer')]);
  const orchestrator = new Orchestrator({ config, store, llm, testRunner: runner, replayDelayMs: 0 });
  const app = await buildServer({ config, store, orchestrator });

  try {
    // Create older run
    const r1 = await app.inject({ method: 'POST', url: '/runs', payload: { taskId: 'slugify', mode: 'live' } });
    const { runId: olderId } = r1.json() as { runId: string };
    await orchestrator.waitForRun(olderId);

    await new Promise((resolve) => setTimeout(resolve, 15));

    // Create newer run
    const r2 = await app.inject({ method: 'POST', url: '/runs', payload: { taskId: 'slugify', mode: 'live' } });
    const { runId: newerId } = r2.json() as { runId: string };
    await orchestrator.waitForRun(newerId);

    // Replay older explicitly while newer exists
    const replayOlderRes = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'replay', sourceRunId: olderId },
    });
    assert.equal(replayOlderRes.statusCode, 201);
    const { runId: replayOlderId } = replayOlderRes.json() as { runId: string };
    await orchestrator.waitForRun(replayOlderId);
    assert.equal(store.getRun(replayOlderId)?.sourceRunId, olderId);
    assert.deepEqual(store.getRun(replayOlderId)?.plan, ['Plan older']);

    // Default replay picks newer
    const replayDefaultRes = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'replay' },
    });
    assert.equal(replayDefaultRes.statusCode, 201);
    const { runId: replayDefaultId } = replayDefaultRes.json() as { runId: string };
    await orchestrator.waitForRun(replayDefaultId);
    assert.equal(store.getRun(replayDefaultId)?.sourceRunId, newerId);
    assert.deepEqual(store.getRun(replayDefaultId)?.plan, ['Plan newer']);

    // 400: sourceRunId with mode live
    const liveWithSource = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'live', sourceRunId: olderId },
    });
    assert.equal(liveWithSource.statusCode, 400);

    // 404: unknown sourceRunId
    const unknownSource = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'replay', sourceRunId: 'does-not-exist' },
    });
    assert.equal(unknownSource.statusCode, 404);

    // 409: replay of a replay run
    const replayOfReplay = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'replay', sourceRunId: replayOlderId },
    });
    assert.equal(replayOfReplay.statusCode, 409);

    // 409: run belongs to another task
    const wrongTask = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'other', mode: 'replay', sourceRunId: olderId },
    });
    assert.equal(wrongTask.statusCode, 409);

    // 409: run not in awaiting_approval or merged
    const failedRun = store.createRun({
      id: 'failed-1',
      taskId: 'slugify',
      mode: 'live',
      status: 'failed',
      branchName: 'run/failed-1',
      workDir: path.join(root, 'runs', 'failed-1'),
    });
    const replayFailed = await app.inject({
      method: 'POST',
      url: '/runs',
      payload: { taskId: 'slugify', mode: 'replay', sourceRunId: failedRun.id },
    });
    assert.equal(replayFailed.statusCode, 409);
  } finally {
    await app.close();
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
