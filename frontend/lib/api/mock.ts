import type {
  AgentRole,
  Finding,
  RejectRunBody,
  Run,
  RunEvent,
  RunMode,
  RunStatus,
  RunSummary,
  StartRunBody,
  Task,
} from '../types';
import { ApiError } from './client';
import type { DevCrewApi, RunEventHandlers } from './events';

const MOCK_TASKS: readonly Task[] = [
  {
    id: 'slugify',
    title: 'Add slugify helper',
    spec: 'Create a slugify(input: string): string helper that trims whitespace, lowercases text, replaces non-alphanumeric runs with single hyphens, and removes leading or trailing hyphens. Add unit tests covering normal input, punctuation, repeated spaces, and empty strings.',
  },
];

const MOCK_DIFF = [
  'diff --git a/src/slugify.js b/src/slugify.js',
  'new file mode 100644',
  'index 0000000..a1b2c3d',
  '--- /dev/null',
  '+++ b/src/slugify.js',
  '@@ -0,0 +1,8 @@',
  '+export function slugify(input) {',
  '+  return String(input)',
  '+    .trim()',
  '+    .toLowerCase()',
  '+    .replace(/[^a-z0-9]+/g, "-")',
  '+    .replace(/^-+|-+$/g, "");',
  '+}',
  'diff --git a/tests/extra/slugify.test.js b/tests/extra/slugify.test.js',
  'new file mode 100644',
  'index 0000000..e4f5a6b',
  '--- /dev/null',
  '+++ b/tests/extra/slugify.test.js',
  '@@ -0,0 +1,6 @@',
  '+import assert from "node:assert/strict";',
  '+import { slugify } from "../../src/slugify.js";',
  '+',
  '+assert.equal(slugify("  Hello, World!  "), "hello-world");',
  '+assert.equal(slugify("already-slug"), "already-slug");',
  '+assert.equal(slugify(""), "");',
].join('\n');

const MOCK_FINDINGS: readonly Finding[] = [
  {
    hunter: 'edge',
    description: 'Non-ASCII accented characters are stripped instead of normalized.',
    confirmed: true,
  },
  {
    hunter: 'security',
    description: 'Regex backtracking risk on very long strings (not reproducible).',
    confirmed: false,
  },
];

const MOCK_PLAN: readonly string[] = [
  'Write unit tests for slugify edge cases',
  'Implement slugify helper in src/slugify.js',
  'Run test suite and review findings',
];

interface MockRunState {
  id: string;
  taskId: string;
  mode: RunMode;
  status: RunStatus;
  round: number;
  failedTestRuns: number;
  createdAt: string;
  plan: readonly string[];
  diff: string;
  testOutput: string;
  findings: readonly Finding[];
  events: RunEvent[];
  subscribers: Set<RunEventHandlers>;
  timers: ReturnType<typeof setTimeout>[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeEvent(
  run: MockRunState,
  type: RunEvent['type'],
  agent: AgentRole | null,
  data: RunEvent['data'],
): RunEvent {
  const seq = run.events.length + 1;
  return {
    runId: run.id,
    seq,
    time: nowIso(),
    type,
    agent,
    data,
  } as RunEvent;
}

function emitEvent(run: MockRunState, event: RunEvent, updateStatus = true): void {
  run.events.push(event);
  if (event.type === 'status.changed' && updateStatus) {
    run.status = event.data.status;
  } else if (event.type === 'tests.finished') {
    run.testOutput = event.data.output;
    if (!event.data.passed) {
      run.failedTestRuns += 1;
    }
  } else if (event.type === 'finding.reported') {
    run.findings = [
      ...run.findings,
      {
        hunter: event.data.hunter,
        description: event.data.description,
        confirmed: event.data.confirmed,
      },
    ];
  }
  for (const subscriber of run.subscribers) {
    subscriber.onEvent(event);
  }
}

function toRun(state: MockRunState): Run {
  return {
    id: state.id,
    taskId: state.taskId,
    mode: state.mode,
    status: state.status,
    plan: state.plan,
    diff: state.diff,
    testOutput: state.testOutput,
    findings: state.findings,
  };
}

function toSummary(state: MockRunState): RunSummary {
  return {
    id: state.id,
    taskId: state.taskId,
    mode: state.mode,
    status: state.status,
    round: state.round,
    failedTestRuns: state.failedTestRuns,
    createdAt: state.createdAt,
  };
}

function scheduleSteps(
  run: MockRunState,
  steps: readonly { readonly delayMs: number; readonly action: () => void }[],
): void {
  let elapsed = 0;
  for (const step of steps) {
    elapsed += step.delayMs;
    const timer = setTimeout(step.action, elapsed);
    run.timers.push(timer);
  }
}

function createSavedRun(
  id: string,
  createdAt: string,
  status: RunStatus,
  includeFailure: boolean,
): MockRunState {
  const run: MockRunState = {
    id,
    taskId: 'slugify',
    mode: 'live',
    status,
    round: 1,
    failedTestRuns: includeFailure ? 1 : 0,
    createdAt,
    plan: MOCK_PLAN,
    diff: MOCK_DIFF,
    testOutput: 'PASS tests/acceptance/slugify.test.js (3 tests)',
    findings: MOCK_FINDINGS,
    events: [],
    subscribers: new Set(),
    timers: [],
  };

  run.events.push(
    makeEvent(run, 'status.changed', null, { status: 'queued' }),
    makeEvent(run, 'status.changed', null, { status: 'planning' }),
    makeEvent(run, 'agent.started', 'lead_plan', { role: 'lead_plan' }),
    makeEvent(run, 'agent.finished', 'lead_plan', {
      summary: JSON.stringify({ plan: MOCK_PLAN }),
      tokens: 180,
      tokensPerSecond: 45,
    }),
    makeEvent(run, 'status.changed', null, { status: 'testing' }),
  );

  if (includeFailure) {
    run.events.push(
      makeEvent(run, 'status.changed', null, { status: 'coding' }),
      makeEvent(run, 'agent.tool_called', 'coder', {
        tool: 'write_file',
        path: 'src/slugify.js',
      }),
      makeEvent(run, 'status.changed', null, { status: 'verifying' }),
      makeEvent(run, 'tests.finished', null, {
        passed: false,
        output: 'FAIL expected "hello-world", received "hello--world"',
        attempt: 1,
      }),
    );
  }

  run.events.push(
    makeEvent(run, 'status.changed', null, { status: 'coding' }),
    makeEvent(run, 'agent.tool_called', 'coder', {
      tool: 'write_file',
      path: 'src/slugify.js',
    }),
    makeEvent(run, 'status.changed', null, { status: 'verifying' }),
    makeEvent(run, 'tests.finished', null, {
      passed: true,
      output: 'PASS tests/acceptance/slugify.test.js (3 tests)',
      attempt: includeFailure ? 2 : 1,
    }),
    makeEvent(run, 'status.changed', null, { status: 'reviewing' }),
    makeEvent(run, 'finding.reported', 'hunter_edge', MOCK_FINDINGS[0]),
    makeEvent(run, 'finding.reported', 'hunter_security', MOCK_FINDINGS[1]),
    makeEvent(run, 'status.changed', null, { status: 'awaiting_approval' }),
  );

  if (status === 'merged') {
    run.events.push(makeEvent(run, 'status.changed', null, { status: 'merged' }));
  }

  return run;
}

export function createMockApi(): DevCrewApi {
  const olderRun = createSavedRun(
    'mock-saved-1',
    '2026-01-01T09:00:00.000Z',
    'merged',
    true,
  );
  const newerRun = createSavedRun(
    'mock-saved-2',
    '2026-01-02T10:30:00.000Z',
    'awaiting_approval',
    false,
  );

  const runs = new Map<string, MockRunState>([
    [olderRun.id, olderRun],
    [newerRun.id, newerRun],
  ]);

  let nextId = 1;

  function scheduleLiveRound(run: MockRunState, isRoundTwo: boolean): void {
    scheduleSteps(run, [
      {
        delayMs: 250,
        action: (): void => {
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'planning' }));
          emitEvent(run, makeEvent(run, 'agent.started', 'lead_plan', { role: 'lead_plan' }));
        },
      },
      {
        delayMs: 400,
        action: (): void => {
          run.plan = MOCK_PLAN;
          emitEvent(
            run,
            makeEvent(run, 'agent.finished', 'lead_plan', {
              summary: JSON.stringify({ plan: MOCK_PLAN }),
              tokens: 210,
              tokensPerSecond: 52,
            }),
          );
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'testing' }));
        },
      },
      {
        delayMs: 500,
        action: (): void => {
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'coding' }));
          emitEvent(
            run,
            makeEvent(run, 'agent.tool_called', 'coder', {
              tool: 'write_file',
              path: 'src/slugify.js',
            }),
          );
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'verifying' }));
          emitEvent(
            run,
            makeEvent(run, 'tests.finished', null, {
              passed: false,
              output: isRoundTwo
                ? 'FAIL expected accented input to normalize'
                : 'FAIL expected "hello-world", received "hello--world"',
              attempt: 1,
            }),
          );
        },
      },
      {
        delayMs: 550,
        action: (): void => {
          run.diff = MOCK_DIFF;
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'coding' }));
          emitEvent(
            run,
            makeEvent(run, 'agent.tool_called', 'coder', {
              tool: 'write_file',
              path: 'src/slugify.js',
            }),
          );
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'verifying' }));
          emitEvent(
            run,
            makeEvent(run, 'tests.finished', null, {
              passed: true,
              output: 'PASS tests/acceptance/slugify.test.js (3 tests)',
              attempt: 2,
            }),
          );
        },
      },
      {
        delayMs: 500,
        action: (): void => {
          run.findings = [];
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'reviewing' }));
          emitEvent(run, makeEvent(run, 'finding.reported', 'hunter_edge', MOCK_FINDINGS[0]));
          emitEvent(run, makeEvent(run, 'finding.reported', 'hunter_security', MOCK_FINDINGS[1]));
          emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'awaiting_approval' }));
        },
      },
    ]);
  }

  return {
    async getTasks(): Promise<readonly Task[]> {
      return MOCK_TASKS;
    },

    async startRun(body: StartRunBody): Promise<{ readonly runId: string }> {
      if (body.taskId !== 'slugify') {
        throw new ApiError(404, `Task not found: ${body.taskId}`);
      }

      if (body.mode === 'replay') {
        const candidates = [...runs.values()]
          .filter(
            (item) =>
              item.taskId === body.taskId &&
              item.mode === 'live' &&
              (item.status === 'awaiting_approval' || item.status === 'merged'),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const source = body.sourceRunId
          ? runs.get(body.sourceRunId)
          : candidates[0];

        if (!source) {
          throw new ApiError(
            body.sourceRunId ? 404 : 409,
            body.sourceRunId
              ? `Run not found: ${body.sourceRunId}`
              : 'No saved live run available to replay',
          );
        }

        if (
          source.taskId !== body.taskId ||
          source.mode !== 'live' ||
          (source.status !== 'awaiting_approval' && source.status !== 'merged')
        ) {
          throw new ApiError(409, `Run ${source.id} cannot be replayed`);
        }

        const id = `mock-replay-${nextId++}`;
        const replayRun: MockRunState = {
          id,
          taskId: body.taskId,
          mode: 'replay',
          status: 'queued',
          round: 1,
          failedTestRuns: 0,
          createdAt: nowIso(),
          plan: [],
          diff: '',
          testOutput: '',
          findings: [],
          events: [],
          subscribers: new Set(),
          timers: [],
        };
        runs.set(id, replayRun);

        const sourceEvents = source.events;

        scheduleSteps(
          replayRun,
          sourceEvents.map((sourceEvent, index) => ({
            delayMs: index === 0 ? 150 : 280,
            action: (): void => {
              const isLast = index === sourceEvents.length - 1;
              if (isLast) {
                replayRun.status = source.status;
                replayRun.plan = source.plan;
                replayRun.diff = source.diff;
                replayRun.testOutput = source.testOutput;
                replayRun.findings = source.findings;
              }
              emitEvent(
                replayRun,
                makeEvent(replayRun, sourceEvent.type, sourceEvent.agent, sourceEvent.data),
                isLast,
              );
            },
          })),
        );

        return { runId: id };
      }

      const id = `mock-live-${nextId++}`;
      const liveRun: MockRunState = {
        id,
        taskId: body.taskId,
        mode: 'live',
        status: 'queued',
        round: 1,
        failedTestRuns: 0,
        createdAt: nowIso(),
        plan: [],
        diff: '',
        testOutput: '',
        findings: [],
        events: [],
        subscribers: new Set(),
        timers: [],
      };
      runs.set(id, liveRun);
      emitEvent(liveRun, makeEvent(liveRun, 'status.changed', null, { status: 'queued' }));
      scheduleLiveRound(liveRun, false);
      return { runId: id };
    },

    async listRuns(): Promise<readonly RunSummary[]> {
      return [...runs.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50)
        .map(toSummary);
    },

    async getRun(id: string): Promise<Run> {
      const run = runs.get(id);
      if (!run) {
        throw new ApiError(404, `Run not found: ${id}`);
      }
      return toRun(run);
    },

    async approveRun(id: string): Promise<{ readonly status: RunStatus }> {
      const run = runs.get(id);
      if (!run) {
        throw new ApiError(404, `Run not found: ${id}`);
      }
      if (run.mode !== 'live' || run.status !== 'awaiting_approval') {
        throw new ApiError(409, 'Only live runs awaiting approval can be approved');
      }
      emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'merged' }));
      return { status: run.status };
    },

    async rejectRun(id: string, body: RejectRunBody): Promise<{ readonly status: RunStatus }> {
      const run = runs.get(id);
      if (!run) {
        throw new ApiError(404, `Run not found: ${id}`);
      }
      if (run.mode !== 'live' || run.status !== 'awaiting_approval') {
        throw new ApiError(409, 'Only live runs awaiting approval can be rejected');
      }
      if (body.comment.trim() === '') {
        throw new ApiError(400, 'Rejection comment is required');
      }
      run.round += 1;
      emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'planning' }));
      scheduleLiveRound(run, true);
      return { status: 'planning' };
    },

    subscribeToRun(id: string, handlers: RunEventHandlers): () => void {
      const run = runs.get(id);
      if (!run) {
        handlers.onConnectionChange('closed');
        return (): void => {};
      }

      run.subscribers.add(handlers);
      handlers.onConnectionChange('open');
      for (const event of run.events) {
        handlers.onEvent(event);
      }

      return (): void => {
        run.subscribers.delete(handlers);
        handlers.onConnectionChange('closed');
      };
    },
  };
}
