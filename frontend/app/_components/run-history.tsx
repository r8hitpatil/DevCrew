'use client';

import Link from 'next/link';
import type { RunSummary, Task } from '@/lib/types';
import { formatDateTime, statusLabel } from '@/lib/run/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export interface RunHistoryProps {
  readonly runs: readonly RunSummary[];
  readonly tasks: readonly Task[];
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly errorMessage: string | null;
  readonly onRetry: () => void;
}

function statusBadgeVariant(
  status: RunSummary['status'],
): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'failed') {
    return 'destructive';
  }
  if (status === 'merged') {
    return 'default';
  }
  if (status === 'awaiting_approval') {
    return 'secondary';
  }
  return 'outline';
}

export function RunHistory({
  runs,
  tasks,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: RunHistoryProps): React.ReactElement {
  const taskTitleById = new Map(tasks.map((task) => [task.id, task.title]));
  const sortedRuns = [...runs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return (
    <section aria-labelledby="run-history-heading" className="space-y-3">
      <h2 id="run-history-heading" className="text-base font-medium tracking-tight">
        Run history
      </h2>

      {isLoading ? (
        <div className="space-y-2 rounded-lg border border-border bg-card p-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-sm text-destructive">
            {errorMessage ?? 'Failed to load run history.'}
          </p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : sortedRuns.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
          No runs yet. Start a live run above to see it here.
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <div className="hidden grid-cols-[minmax(0,1.5fr)_140px_80px_80px_110px_100px] gap-3 border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
            <span>Task</span>
            <span>Status</span>
            <span>Mode</span>
            <span>Round</span>
            <span>Failed tests</span>
            <span className="text-right">Started</span>
          </div>
          <ul className="divide-y divide-border">
            {sortedRuns.map((run) => {
              const title = taskTitleById.get(run.taskId) ?? run.taskId;
              return (
                <li key={run.id}>
                  <Link
                    href={`/runs/${run.id}`}
                    className="grid grid-cols-1 gap-2 px-4 py-3 text-sm transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none md:grid-cols-[minmax(0,1.5fr)_140px_80px_80px_110px_100px] md:items-center md:gap-3"
                  >
                    <div className="min-w-0 font-medium text-foreground">
                      <span className="block truncate">{title}</span>
                    </div>
                    <div>
                      <Badge variant={statusBadgeVariant(run.status)}>
                        {statusLabel(run.status)}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground md:text-sm">
                      <span className="md:hidden">Mode: </span>
                      {run.mode === 'replay' ? 'Replay' : 'Live'}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground md:text-sm">
                      <span className="font-sans md:hidden">Round: </span>
                      {run.round}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground md:text-sm">
                      <span className="font-sans md:hidden">Failed tests: </span>
                      {run.failedTestRuns}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground md:text-right">
                      <span className="font-sans md:hidden">Started: </span>
                      {formatDateTime(run.createdAt)}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
