import assert from 'node:assert/strict';
import test from 'node:test';
import { applyRunEvent, initialRunLiveState, type RunLiveState } from '../run/reducer';
import type { CreateTaskBody } from '../types';
import type { DevCrewApi } from './events';
import { createMockApi } from './mock';

const RUN_MS = 120_000;

const TASKS: readonly CreateTaskBody[] = [
  {
    title: 'Reverse words',
    description: 'Return the words of a sentence in reverse order.',
    functionName: 'reverseWords',
    examples: [{ input: 'hello world', output: 'world hello' }],
  },
  {
    title: 'Mask email',
    description: 'Hide the name part of an email address.',
    functionName: 'maskEmail',
    examples: [{ input: 'sam@example.org', output: 's***@example.org' }],
  },
  {
    title: 'Format duration',
    description: 'Turn a number of seconds into short text.',
    functionName: 'formatDuration',
    examples: [{ input: 90, output: '1m 30s' }],
  },
];

function watch(api: DevCrewApi, runId: string): () => RunLiveState {
  let state = initialRunLiveState;
  api.subscribeToRun(runId, {
    onEvent: (event) => {
      state = applyRunEvent(state, event);
    },
    onConnectionChange: () => {},
  });
  return () => state;
}

test('each task plays its own story up to approval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const api = createMockApi();
  const expected = [
    { taskId: 'reverse-words', passed: [false, true], confirmed: [false] },
    { taskId: 'mask-email', passed: [true, true], confirmed: [false] },
    { taskId: 'format-duration', passed: [true], confirmed: [false] },
  ];

  for (const [index, body] of TASKS.entries()) {
    const { taskId, passed, confirmed } = expected[index]!;
    await api.createTask(body);
    const { runId } = await api.startRun({ taskId, mode: 'live' });
    assert.match(runId, /^[0-9a-f]{8}$/);
    const live = watch(api, runId);
    t.mock.timers.tick(RUN_MS);

    const run = await api.getRun(runId);
    assert.equal(run.status, 'awaiting_approval');
    assert.ok(run.plan.length > 0);
    assert.ok(run.diff.includes(`src/${taskId}.js`));
    assert.deepEqual(live().testRuns.map((testRun) => testRun.passed), passed);
    assert.deepEqual(live().findings.map((finding) => finding.confirmed), confirmed);
    assert.equal((await api.approveRun(runId)).status, 'merged');
  }
});

test('a rejected run plays a second round with a new diff', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const api = createMockApi();
  await api.createTask(TASKS[2]!);
  const { runId } = await api.startRun({ taskId: 'format-duration', mode: 'live' });
  const live = watch(api, runId);
  t.mock.timers.tick(RUN_MS);
  const firstDiff = (await api.getRun(runId)).diff;

  await api.rejectRun(runId, { comment: 'Return 0s for negative numbers.' });
  t.mock.timers.tick(RUN_MS);
  const run = await api.getRun(runId);
  assert.equal(run.status, 'awaiting_approval');
  assert.equal(live().round, 2);
  assert.notEqual(run.diff, firstDiff);
  assert.ok(run.diff.includes('input <= 0'));
});

test('only one live run can work at a time, and a saved run can be replayed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const api = createMockApi();
  await api.startRun({ taskId: 'slugify', mode: 'live' });
  await assert.rejects(api.startRun({ taskId: 'slugify', mode: 'live' }), /still working/);

  const { runId } = await api.startRun({ taskId: 'slugify', mode: 'replay' });
  t.mock.timers.tick(RUN_MS);
  assert.equal((await api.getRun(runId)).status, 'merged');
});
