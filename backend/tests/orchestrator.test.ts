import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import { Orchestrator } from '../src/core/orchestrator.js';
import { FakeLlmClient } from '../src/llm/fake.js';
import type { TestRunner, TestRunRequest, TestRunResult } from '../src/sandbox/runner.js';
import { SqliteStore } from '../src/store/sqlite.js';

function createTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-orch-'));
  const demoTasksDir = path.join(root, 'demo-tasks');
  const starterDir = path.join(demoTasksDir, 'slugify', 'starter');
  fs.mkdirSync(path.join(starterDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(starterDir, 'tests', 'acceptance'), { recursive: true });
  fs.writeFileSync(
    path.join(demoTasksDir, 'slugify', 'spec.md'),
    '# Slugify\n\nImplement slugify(text).\n',
  );
  fs.writeFileSync(
    path.join(starterDir, 'src', 'slugify.js'),
    'export function slugify() { return ""; }\n',
  );
  fs.writeFileSync(
    path.join(starterDir, 'tests', 'acceptance', 'slugify.test.js'),
    '// acceptance test\n',
  );

  const config = loadConfig({
    demoTasksDir,
    runsDir: path.join(root, 'runs'),
    dbPath: path.join(root, 'devcrew.sqlite'),
    maxCodingAttempts: 3,
    maxBugFixRounds: 1,
  });
  const store = new SqliteStore(config.dbPath);
  return { root, config, store };
}

class MockTestRunner implements TestRunner {
  private readonly acceptanceQueue: TestRunResult[];
  private readonly reproHandler: (req: TestRunRequest) => TestRunResult;

  constructor(
    acceptanceResults: readonly TestRunResult[],
    reproHandler: (req: TestRunRequest) => TestRunResult = () => ({
      passed: true,
      exitCode: 0,
      output: 'ok',
      timedOut: false,
      durationMs: 5,
    }),
  ) {
    this.acceptanceQueue = [...acceptanceResults];
    this.reproHandler = reproHandler;
  }

  async runTests(request: TestRunRequest): Promise<TestRunResult> {
    if (request.extraTestFile) {
      return this.reproHandler(request);
    }
    if (request.testSubdir === 'tests/extra') {
      return { passed: true, exitCode: 0, output: 'extra ok', timedOut: false, durationMs: 5 };
    }
    const next = this.acceptanceQueue.shift();
    if (!next) {
      throw new Error('MockTestRunner ran out of acceptance test results');
    }
    return next;
  }
}

test('orchestrator retries coder, confirms planted bug via failing repro test, and approves/merges', async () => {
  const { root, config, store } = createTempEnv();
  try {
    const llm = new FakeLlmClient([
      // Round 1: lead_plan
      { content: JSON.stringify({ plan: ['Implement slugify in src/slugify.js'] }) },
      // test_writer
      {
        toolCalls: [
          {
            name: 'write_file',
            arguments: { path: 'tests/extra/extra.test.js', content: '// extra\n' },
          },
        ],
      },
      { content: 'Added extra test.' },
      // coder attempt 1 (fails acceptance test)
      {
        toolCalls: [
          {
            name: 'write_file',
            arguments: {
              path: 'src/slugify.js',
              content: 'export function slugify(t) { return String(t).toLowerCase(); }\n',
            },
          },
        ],
      },
      { content: 'First attempt.' },
      // coder attempt 2 (passes acceptance test, still has planted bug)
      {
        toolCalls: [
          {
            name: 'write_file',
            arguments: {
              path: 'src/slugify.js',
              content: 'export function slugify(t) { return String(t).trim().toLowerCase().replace(/\\s+/g, "-"); }\n',
            },
          },
        ],
      },
      { content: 'Second attempt.' },
      // hunters pass 1: logic finds a real bug, edge hallucinates one
      {
        content: JSON.stringify({
          findings: [
            { description: 'Does not strip punctuation', reproTest: '// fails repro' },
          ],
        }),
      },
      { content: JSON.stringify({ findings: [] }) },
      {
        content: JSON.stringify({
          findings: [
            { description: 'Invented bug', reproTest: '// passes repro' },
          ],
        }),
      },
      // lead_review pass 1
      { content: JSON.stringify({ summary: '1 confirmed bug, fixing.' }) },
      // bug-fix round coder
      {
        toolCalls: [
          {
            name: 'write_file',
            arguments: {
              path: 'src/slugify.js',
              content:
                'export function slugify(t) { return String(t).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }\n',
            },
          },
        ],
      },
      { content: 'Fixed punctuation handling.' },
      // hunters pass 2: clean
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ findings: [] }) },
      // lead_review pass 2
      { content: JSON.stringify({ summary: 'All clear.' }) },
    ]);

    const runner = new MockTestRunner(
      [
        { passed: false, exitCode: 1, output: 'expected hello-world', timedOut: false, durationMs: 10 },
        { passed: true, exitCode: 0, output: 'pass 2', timedOut: false, durationMs: 10 },
        { passed: true, exitCode: 0, output: 'pass 2', timedOut: false, durationMs: 10 },
      ],
      (req) => {
        if (req.extraTestFile?.content.includes('fails repro')) {
          return { passed: false, exitCode: 1, output: 'repro failed', timedOut: false, durationMs: 5 };
        }
        return { passed: true, exitCode: 0, output: 'repro passed', timedOut: false, durationMs: 5 };
      },
    );

    const orch = new Orchestrator({ config, store, llm, testRunner: runner, replayDelayMs: 0 });
    const started = orch.startRun('slugify', 'live');
    await orch.waitForRun(started.id);

    const finished = store.getRun(started.id);
    assert.ok(finished);
    assert.equal(finished.status, 'awaiting_approval');
    assert.match(finished.diff, /replace\(\/\[\^a-z0-9\]/);

    const events = store.getEvents(started.id);
    const findingEvents = events.filter((e) => e.type === 'finding.reported');
    assert.equal(findingEvents.length, 2);
    assert.deepEqual(
      findingEvents.map((e) => ({
        hunter: (e.data as { hunter: string }).hunter,
        confirmed: (e.data as { confirmed: boolean }).confirmed,
      })),
      [
        { hunter: 'logic', confirmed: true },
        { hunter: 'edge', confirmed: false },
      ],
    );

    const testEvents = events.filter((e) => e.type === 'tests.finished');
    assert.equal(testEvents.length, 3);

    // Approve merges the branch
    const merged = orch.approveRun(started.id);
    assert.equal(merged.status, 'merged');
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('orchestrator reject starts a new round back at planning', async () => {
  const { root, config, store } = createTempEnv();
  try {
    const llm = new FakeLlmClient([
      // Round 1
      { content: JSON.stringify({ plan: ['Implement slugify'] }) },
      { content: 'no extra tests' },
      { content: 'coded' },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ summary: 'looks good' }) },
      // Round 2 after reject
      { content: JSON.stringify({ plan: ['Address reviewer comment'] }) },
      { content: 'no extra tests' },
      { content: 'updated code' },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ findings: [] }) },
      { content: JSON.stringify({ summary: 'addressed comment' }) },
    ]);

    const runner = new MockTestRunner([
      { passed: true, exitCode: 0, output: 'ok', timedOut: false, durationMs: 5 },
      { passed: true, exitCode: 0, output: 'ok', timedOut: false, durationMs: 5 },
    ]);

    const orch = new Orchestrator({ config, store, llm, testRunner: runner, replayDelayMs: 0 });
    const started = orch.startRun('slugify', 'live');
    await orch.waitForRun(started.id);

    const rejected = orch.rejectRun(started.id, 'Handle leading dashes better');
    assert.equal(rejected.status, 'planning');
    assert.equal(rejected.round, 2);

    await orch.waitForRun(started.id);
    const completedRound2 = store.getRun(started.id);
    assert.ok(completedRound2);
    assert.equal(completedRound2.status, 'awaiting_approval');
    assert.deepEqual(completedRound2.plan, ['Address reviewer comment']);
  } finally {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
