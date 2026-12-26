import type {
  CreateTaskBody,
  RejectRunBody,
  Run,
  RunEvent,
  RunStatus,
  RunSummary,
  StartRunBody,
  Task,
} from '../types';

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface RunEventHandlers {
  readonly onEvent: (event: RunEvent) => void;
  readonly onConnectionChange: (state: ConnectionState) => void;
}

export interface DevCrewApi {
  getTasks(): Promise<readonly Task[]>;
  createTask(body: CreateTaskBody): Promise<Task>;
  startRun(body: StartRunBody): Promise<{ readonly runId: string }>;
  listRuns(): Promise<readonly RunSummary[]>;
  getRun(id: string): Promise<Run>;
  approveRun(id: string): Promise<{ readonly status: RunStatus }>;
  rejectRun(id: string, body: RejectRunBody): Promise<{ readonly status: RunStatus }>;
  subscribeToRun(id: string, handlers: RunEventHandlers): () => void;
}
