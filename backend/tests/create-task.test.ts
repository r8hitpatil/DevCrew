import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
import type { CreateTaskBody, Task } from '../src/types.js';

const VALID_BODY: CreateTaskBody = {
  title: 'Reverse words',
  description: 'Reverse the order of the words.',
  functionName: 'reverseWords',
  examples: [
    { input: 'hello world', output: 'world hello' },
    { input: 'a "quoted" `word`\n${x}', output: '${x} `word` "quoted" a' },
  ],
};

async function setupEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-create-task-'));
  const demoTasksDir = path.join(root, 'demo-tasks');
  const config = loadConfig({ demoTasksDir, runsDir: path.join(root, 'runs'), dbPath: ':memory:' });
  const store = new SqliteStore(config.dbPath);
  const testRunner: TestRunner = {
    async runTests() {
      return { passed: true, exitCode: 0, output: '', timedOut: false, durationMs: 1 };
    },
  };
  const orchestrator = new Orchestrator({ config, store, llm: new FakeLlmClient([]), testRunner });
  const app = await buildServer({ config, store, orchestrator });
  const create = (payload: object) => app.inject({ method: 'POST', url: '/tasks', payload });
  const cleanup = async (): Promise<void> => {
    await app.close();
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  };
  return { app, demoTasksDir, create, cleanup };
}

function runAcceptanceTests(starterDir: string): number | null {
  // The outer test runner sets NODE_TEST_CONTEXT, which would change the exit code of a nested run.
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  return spawnSync(process.execPath, ['--test', 'tests/acceptance/reverse-words.test.js'], {
    cwd: starterDir,
    env,
  }).status;
}

test('POST /tasks creates a task that is listed and whose tests judge the code', async () => {
  const { app, demoTasksDir, create, cleanup } = await setupEnv();
  try {
    const res = await create(VALID_BODY);
    assert.equal(res.statusCode, 201);
    const created = res.json() as Task;
    assert.equal(created.id, 'reverse-words');
    assert.equal(created.title, 'Reverse words');
    assert.match(created.spec, /reverseWords\("hello world"\)/);

    const listed = (await app.inject({ method: 'GET', url: '/tasks' })).json() as Task[];
    assert.deepEqual(listed, [created]);

    const starterDir = path.join(demoTasksDir, 'reverse-words', 'starter');
    assert.notEqual(runAcceptanceTests(starterDir), 0);
    fs.writeFileSync(
      path.join(starterDir, 'src', 'reverse-words.js'),
      "export function reverseWords(input) { return input.split(/\\s+/).reverse().join(' '); }\n",
    );
    assert.equal(runAcceptanceTests(starterDir), 0);
  } finally {
    await cleanup();
  }
});

test('POST /tasks accepts numbers, lists, and objects as example values', async () => {
  const { demoTasksDir, create, cleanup } = await setupEnv();
  try {
    const res = await create({
      ...VALID_BODY,
      functionName: 'countItems',
      examples: [
        { input: ['a', 'b'], output: { total: 2 } },
        { input: [], output: null },
      ],
    });
    assert.equal(res.statusCode, 201);
    const testFile = fs.readFileSync(
      path.join(demoTasksDir, 'count-items', 'starter', 'tests', 'acceptance', 'count-items.test.js'),
      'utf8',
    );
    assert.match(testFile, /assert\.deepEqual\(countItems\(\["a","b"\]\), \{"total":2\}\)/);
  } finally {
    await cleanup();
  }
});

test('POST /tasks never overwrites an existing task', async () => {
  const { app, create, cleanup } = await setupEnv();
  try {
    assert.equal((await create(VALID_BODY)).statusCode, 201);
    const duplicate = await create({ ...VALID_BODY, title: 'Something else' });
    assert.equal(duplicate.statusCode, 409);
    assert.match((duplicate.json() as { error: string }).error, /already exists/);
    const listed = (await app.inject({ method: 'GET', url: '/tasks' })).json() as Task[];
    assert.equal(listed[0]?.title, 'Reverse words');
  } finally {
    await cleanup();
  }
});

test('POST /tasks rejects invalid input with a readable message and writes nothing', async () => {
  const { demoTasksDir, create, cleanup } = await setupEnv();
  const [first] = VALID_BODY.examples;
  try {
    const invalidBodies: ReadonlyArray<readonly [object, RegExp]> = [
      [{ ...VALID_BODY, title: '  ' }, /title/i],
      [{ ...VALID_BODY, title: 'two\nlines' }, /title/i],
      [{ ...VALID_BODY, description: '' }, /description/i],
      [{ ...VALID_BODY, functionName: '../escape' }, /function name/i],
      [{ ...VALID_BODY, functionName: 'delete' }, /reserved/i],
      [{ ...VALID_BODY, functionName: 'con' }, /reserved/i],
      [{ ...VALID_BODY, examples: [first] }, /2 examples/i],
      [{ ...VALID_BODY, examples: [first, { input: 'hello world', output: 'other' }] }, /same input/i],
    ];
    for (const [body, message] of invalidBodies) {
      const res = await create(body);
      assert.equal(res.statusCode, 400, JSON.stringify(body));
      assert.match((res.json() as { error: string }).error, message);
    }
    assert.equal(fs.existsSync(demoTasksDir), false);
  } finally {
    await cleanup();
  }
});
