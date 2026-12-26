export type RunMode = 'live' | 'replay';

export type RunStatus =
  | 'queued'
  | 'planning'
  | 'testing'
  | 'coding'
  | 'verifying'
  | 'reviewing'
  | 'awaiting_approval'
  | 'merged'
  | 'failed';

export type HunterKind = 'logic' | 'security' | 'edge';

export type AgentRole =
  | 'lead_plan'
  | 'test_writer'
  | 'coder'
  | 'hunter_logic'
  | 'hunter_security'
  | 'hunter_edge'
  | 'lead_review';

export interface Task {
  readonly id: string;
  readonly title: string;
  readonly spec: string;
}

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface TaskExample {
  readonly input: JsonValue;
  readonly output: JsonValue;
}

export interface CreateTaskBody {
  readonly title: string;
  readonly description: string;
  readonly functionName: string;
  readonly examples: readonly TaskExample[];
}

export interface Finding {
  readonly hunter: HunterKind;
  readonly description: string;
  readonly confirmed: boolean;
}

export interface RunRecord {
  readonly id: string;
  readonly taskId: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
  readonly plan: readonly string[];
  readonly diff: string;
  readonly testOutput: string;
  readonly findings: readonly Finding[];
  readonly branchName: string;
  readonly workDir: string;
  readonly sourceRunId: string | null;
  readonly rejectionComment: string | null;
  readonly round: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RunResponse {
  readonly id: string;
  readonly taskId: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
  readonly plan: readonly string[];
  readonly diff: string;
  readonly testOutput: string;
  readonly findings: readonly Finding[];
}

export interface RunSummary {
  readonly id: string;
  readonly taskId: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
  readonly round: number;
  readonly failedTestRuns: number;
  readonly createdAt: string;
}

export interface StartRunBody {
  readonly taskId: string;
  readonly mode: RunMode;
  readonly sourceRunId?: string;
}

export interface RejectRunBody {
  readonly comment: string;
}

export interface EventDataMap {
  readonly 'status.changed': {
    readonly status: RunStatus;
  };
  readonly 'agent.started': {
    readonly role: AgentRole;
  };
  readonly 'agent.tool_called': {
    readonly tool: string;
    readonly path: string;
  };
  readonly 'agent.finished': {
    readonly summary: string;
    readonly tokens: number;
    readonly tokensPerSecond: number;
  };
  readonly 'tests.finished': {
    readonly passed: boolean;
    readonly output: string;
    readonly attempt: number;
  };
  readonly 'finding.reported': {
    readonly hunter: HunterKind;
    readonly description: string;
    readonly confirmed: boolean;
  };
  readonly 'run.failed': {
    readonly reason: string;
  };
}

export type RunEventType = keyof EventDataMap;

export interface RunEvent<T extends RunEventType = RunEventType> {
  readonly runId: string;
  readonly seq: number;
  readonly time: string;
  readonly type: T;
  readonly agent: AgentRole | null;
  readonly data: EventDataMap[T];
}

export function toRunResponse(record: RunRecord): RunResponse {
  return {
    id: record.id,
    taskId: record.taskId,
    mode: record.mode,
    status: record.status,
    plan: record.plan,
    diff: record.diff,
    testOutput: record.testOutput,
    findings: record.findings,
  };
}
