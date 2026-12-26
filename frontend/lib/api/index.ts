import { ApiError, createHttpApi } from './client';
import type { ConnectionState, DevCrewApi, RunEventHandlers } from './events';
import { createMockApi } from './mock';

export { ApiError };
export type { ConnectionState, DevCrewApi, RunEventHandlers };

export const api: DevCrewApi =
  process.env.NEXT_PUBLIC_USE_MOCK === '1' ? createMockApi() : createHttpApi();
