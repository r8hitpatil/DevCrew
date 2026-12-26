import type { RunStatus, RunSummary } from '../types';

export function isReplayable(run: RunSummary): boolean {
  return (
    run.mode === 'live' &&
    (run.status === 'awaiting_approval' || run.status === 'merged')
  );
}

export function isFinished(status: RunStatus): boolean {
  return status === 'merged' || status === 'failed';
}
