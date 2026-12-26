import type {
  AgentRole,
  CreateTaskBody,
  Finding,
  JsonValue,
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
import { buildRoundSteps, SCENARIOS, SLUGIFY_SPEC, type ScenarioRound } from './scenarios';

const INITIAL_TASKS: readonly Task[] = [{ id: 'slugify', title: 'Slugify', spec: SLUGIFY_SPEC }];

const DAY_MS = 24 * 60 * 60 * 1000;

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
}

function nowIso(): string {
  return new Date().toISOString();
}

function createRunId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

function createRunState(taskId: string, mode: RunMode, createdAt: string): MockRunState {
  return {
    id: createRunId(),
    taskId,
    mode,
    status: 'queued',
    round: 1,
    failedTestRuns: 0,
    createdAt,
    plan: [],
    diff: '',
    testOutput: '',
    findings: [],
    events: [],
    subscribers: new Set(),
  };
}

function toKebabCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

/** Builds the same spec text as the backend's create-task module. */
function buildSpec(taskId: string, body: CreateTaskBody): string {
  const { title, description, functionName, examples } = body;
  const formatExample = (input: JsonValue, output: JsonValue): string =>
    `- \`${functionName}(${JSON.stringify(input)})\` → \`${JSON.stringify(output)}\``;
  return [
    `# ${title}`,
    '',
    description,
    '',
    '## Requirements',
    `- Implement \`${functionName}(input)\` in \`src/${taskId}.js\`.`,
    '- Export it as a named ES module function.',
    '',
    '## Examples',
    ...examples.map(({ input, output }) => formatExample(input, output)),
    '',
    '## Rules',
    '- Only edit files inside `src/`.',
    '- Do not add npm dependencies.',
    '- Acceptance tests in `tests/acceptance/` are read-only and decide pass or fail.',
    '',
  ].join('\n');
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
    if (event.data.status === 'planning' || event.data.status === 'reviewing') {
      run.findings = [];
    }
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
  steps: readonly { readonly delayMs: number; readonly action: () => void }[],
): void {
  let elapsed = 0;
  for (const step of steps) {
    elapsed += step.delayMs;
    setTimeout(step.action, elapsed);
  }
}

function getRound(run: MockRunState): ScenarioRound {
  const rounds = SCENARIOS[run.taskId] ?? [];
  const round = rounds[Math.min(run.round, rounds.length) - 1];
  if (!round) {
    throw new ApiError(409, `No scenario for task: ${run.taskId}`);
  }
  return round;
}

function applyStep(run: MockRunState, round: ScenarioRound, event: RunEvent): void {
  if (event.type === 'agent.finished' && event.agent === 'lead_plan') {
    run.plan = round.plan;
  } else if (event.type === 'status.changed' && event.data.status === 'awaiting_approval') {
    run.diff = round.diff;
  }
  emitEvent(run, event);
}

function scheduleRound(run: MockRunState): void {
  const round = getRound(run);
  scheduleSteps(
    buildRoundSteps(run.taskId, round).map((step) => ({
      delayMs: step.delayMs,
      action: (): void => applyStep(run, round, makeEvent(run, step.type, step.agent, step.data)),
    })),
  );
}

/** Builds a finished run so history and replay have something to show. */
function createSavedRun(taskId: string, startedAtMs: number): MockRunState {
  const run = createRunState(taskId, 'live', new Date(startedAtMs).toISOString());
  const round = getRound(run);
  let elapsedMs = 0;
  const add = (type: RunEvent['type'], agent: AgentRole | null, data: RunEvent['data']): void => {
    const time = new Date(startedAtMs + elapsedMs).toISOString();
    applyStep(run, round, { ...makeEvent(run, type, agent, data), time });
  };

  add('status.changed', null, { status: 'queued' });
  add('status.changed', null, { status: 'planning' });
  for (const step of buildRoundSteps(taskId, round)) {
    elapsedMs += step.delayMs;
    add(step.type, step.agent, step.data);
  }
  add('status.changed', null, { status: 'merged' });
  return run;
}

export function createMockApi(): DevCrewApi {
  const savedRun = createSavedRun('slugify', Date.now() - DAY_MS);
  const runs = new Map<string, MockRunState>([[savedRun.id, savedRun]]);
  let tasks = INITIAL_TASKS;

  function assertNoWorkingLiveRun(): void {
    const working = [...runs.values()].find(
      (run) =>
        run.mode === 'live' &&
        run.status !== 'awaiting_approval' &&
        run.status !== 'merged' &&
        run.status !== 'failed',
    );
    if (working) {
      throw new ApiError(
        409,
        `Live run ${working.id} is still working. Wait for it to finish first.`,
      );
    }
  }

  return {
    async getTasks(): Promise<readonly Task[]> {
      return tasks;
    },

    async createTask(body: CreateTaskBody): Promise<Task> {
      const id = toKebabCase(body.functionName);
      if (tasks.some((task) => task.id === id)) {
        throw new ApiError(409, `Task already exists: ${id}`);
      }
      const title = body.title.trim();
      const description = body.description.trim();
      const task: Task = { id, title, spec: buildSpec(id, { ...body, title, description }) };
      tasks = [...tasks, task].sort((a, b) => a.id.localeCompare(b.id));
      return task;
    },

    async startRun(body: StartRunBody): Promise<{ readonly runId: string }> {
      if (!tasks.some((task) => task.id === body.taskId)) {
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

        const replayRun = createRunState(body.taskId, 'replay', nowIso());
        runs.set(replayRun.id, replayRun);

        const sourceEvents = source.events;

        scheduleSteps(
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

        return { runId: replayRun.id };
      }

      assertNoWorkingLiveRun();
      const liveRun = createRunState(body.taskId, 'live', nowIso());
      getRound(liveRun);
      runs.set(liveRun.id, liveRun);
      emitEvent(liveRun, makeEvent(liveRun, 'status.changed', null, { status: 'queued' }));
      emitEvent(liveRun, makeEvent(liveRun, 'status.changed', null, { status: 'planning' }));
      scheduleRound(liveRun);
      return { runId: liveRun.id };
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
      assertNoWorkingLiveRun();
      run.round += 1;
      emitEvent(run, makeEvent(run, 'status.changed', null, { status: 'planning' }));
      scheduleRound(run);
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
