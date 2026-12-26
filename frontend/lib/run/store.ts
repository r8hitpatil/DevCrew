import { create } from 'zustand';
import type { ConnectionState } from '../api/events';
import type { RunEvent } from '../types';
import { applyRunEvent, initialRunLiveState, type RunLiveState } from './reducer';

export interface RunStoreState {
  readonly runId: string | null;
  readonly live: RunLiveState;
  readonly connection: ConnectionState;
  readonly reset: (runId: string) => void;
  readonly applyEvent: (event: RunEvent) => void;
  readonly setConnection: (state: ConnectionState) => void;
}

export const useRunStore = create<RunStoreState>((set) => ({
  runId: null,
  live: initialRunLiveState,
  connection: 'connecting',
  reset: (runId: string): void => {
    set({
      runId,
      live: initialRunLiveState,
      connection: 'connecting',
    });
  },
  applyEvent: (event: RunEvent): void => {
    set((current) => {
      if (current.runId !== event.runId) {
        return current;
      }
      const nextLive = applyRunEvent(current.live, event);
      if (nextLive === current.live) {
        return current;
      }
      return { live: nextLive };
    });
  },
  setConnection: (connection: ConnectionState): void => {
    set({ connection });
  },
}));
