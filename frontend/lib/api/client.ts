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
import type { DevCrewApi, RunEventHandlers } from './events';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function getBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  return (configured && configured.trim() !== '' ? configured : 'http://127.0.0.1:4000').replace(
    /\/+$/,
    '',
  );
}

function readErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const errorValue = (payload as Readonly<Record<string, unknown>>).error;
    if (typeof errorValue === 'string' && errorValue.trim() !== '') {
      return errorValue;
    }
  }
  return fallback;
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: { readonly method?: string; readonly body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  let body: string | undefined;

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
    });
  } catch {
    throw new ApiError(0, `Cannot reach the DevCrew backend at ${baseUrl}`);
  }

  let parsed: unknown = null;
  const text = await response.text();
  if (text !== '') {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      readErrorMessage(parsed, `Request failed with status ${response.status}`),
    );
  }

  return parsed as T;
}

export function createHttpApi(baseUrl: string = getBaseUrl()): DevCrewApi {
  return {
    getTasks(): Promise<readonly Task[]> {
      return requestJson<readonly Task[]>(baseUrl, '/tasks');
    },
    createTask(body: CreateTaskBody): Promise<Task> {
      return requestJson<Task>(baseUrl, '/tasks', { method: 'POST', body });
    },
    startRun(body: StartRunBody): Promise<{ readonly runId: string }> {
      return requestJson<{ readonly runId: string }>(baseUrl, '/runs', {
        method: 'POST',
        body,
      });
    },
    listRuns(): Promise<readonly RunSummary[]> {
      return requestJson<readonly RunSummary[]>(baseUrl, '/runs');
    },
    getRun(id: string): Promise<Run> {
      return requestJson<Run>(baseUrl, `/runs/${encodeURIComponent(id)}`);
    },
    approveRun(id: string): Promise<{ readonly status: RunStatus }> {
      return requestJson<{ readonly status: RunStatus }>(
        baseUrl,
        `/runs/${encodeURIComponent(id)}/approve`,
        { method: 'POST' },
      );
    },
    rejectRun(id: string, body: RejectRunBody): Promise<{ readonly status: RunStatus }> {
      return requestJson<{ readonly status: RunStatus }>(
        baseUrl,
        `/runs/${encodeURIComponent(id)}/reject`,
        { method: 'POST', body },
      );
    },
    subscribeToRun(id: string, handlers: RunEventHandlers): () => void {
      handlers.onConnectionChange('connecting');
      const source = new EventSource(`${baseUrl}/runs/${encodeURIComponent(id)}/events`);

      source.onopen = (): void => {
        handlers.onConnectionChange('open');
      };

      source.onmessage = (message: MessageEvent<string>): void => {
        try {
          const parsed = JSON.parse(message.data) as unknown;
          handlers.onEvent(parsed as RunEvent);
        } catch {
          // Ignore malformed event payloads so the stream stays alive.
        }
      };

      source.onerror = (): void => {
        if (source.readyState === EventSource.CONNECTING) {
          handlers.onConnectionChange('reconnecting');
        } else if (source.readyState === EventSource.CLOSED) {
          handlers.onConnectionChange('closed');
        }
      };

      return (): void => {
        source.close();
        handlers.onConnectionChange('closed');
      };
    },
  };
}
