import type { Finding, RunEvent, RunStatus } from '../types';

export interface TestRun {
  readonly seq: number;
  readonly passed: boolean;
  readonly output: string;
  readonly attempt: number;
}

export interface RunLiveState {
  readonly events: readonly RunEvent[];
  readonly lastSeq: number;
  readonly status: RunStatus | null;
  readonly lastActiveStatus: RunStatus | null;
  readonly round: number;
  readonly testRuns: readonly TestRun[];
  readonly findings: readonly Finding[];
  readonly failureReason: string | null;
}

export const initialRunLiveState: RunLiveState = {
  events: [],
  lastSeq: 0,
  status: null,
  lastActiveStatus: null,
  round: 1,
  testRuns: [],
  findings: [],
  failureReason: null,
};

export function applyRunEvent(state: RunLiveState, event: RunEvent): RunLiveState {
  if (event.seq <= state.lastSeq) {
    return state;
  }

  const events = [...state.events, event];
  let status = state.status;
  let lastActiveStatus = state.lastActiveStatus;
  let round = state.round;
  let testRuns = state.testRuns;
  let findings = state.findings;
  let failureReason = state.failureReason;

  switch (event.type) {
    case 'status.changed': {
      const nextStatus = event.data.status;
      if (state.status === 'awaiting_approval' && nextStatus === 'planning') {
        round += 1;
      }
      if (nextStatus === 'planning') {
        testRuns = [];
        findings = [];
        failureReason = null;
      } else if (nextStatus === 'reviewing') {
        findings = [];
      }
      status = nextStatus;
      if (nextStatus !== 'failed') {
        lastActiveStatus = nextStatus;
      }
      break;
    }
    case 'tests.finished': {
      testRuns = [
        ...state.testRuns,
        {
          seq: event.seq,
          passed: event.data.passed,
          output: event.data.output,
          attempt: event.data.attempt,
        },
      ];
      break;
    }
    case 'finding.reported': {
      findings = [
        ...state.findings,
        {
          hunter: event.data.hunter,
          description: event.data.description,
          confirmed: event.data.confirmed,
        },
      ];
      break;
    }
    case 'run.failed': {
      failureReason = event.data.reason;
      break;
    }
    case 'agent.started':
    case 'agent.tool_called':
    case 'agent.finished':
      break;
  }

  return {
    events,
    lastSeq: event.seq,
    status,
    lastActiveStatus,
    round,
    testRuns,
    findings,
    failureReason,
  };
}
