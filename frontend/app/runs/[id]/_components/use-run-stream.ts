'use client';

import { useEffect } from 'react';
import { api } from '@/lib/api';
import { isFinished } from '@/lib/run/history';
import { useRunStore } from '@/lib/run/store';

export function useRunStream(runId: string, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }

    const store = useRunStore.getState();
    store.reset(runId);

    let active = true;
    let unsubscribe: (() => void) | null = null;

    unsubscribe = api.subscribeToRun(runId, {
      onEvent: (event) => {
        if (!active) {
          return;
        }
        useRunStore.getState().applyEvent(event);
        if (event.type === 'status.changed' && isFinished(event.data.status)) {
          unsubscribe?.();
          unsubscribe = null;
          useRunStore.getState().setConnection('closed');
        }
      },
      onConnectionChange: (state) => {
        if (!active) {
          return;
        }
        useRunStore.getState().setConnection(state);
      },
    });

    return () => {
      active = false;
      unsubscribe?.();
      unsubscribe = null;
    };
  }, [runId, enabled]);
}
