'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { isFinished, isReplayable } from '@/lib/run/history';
import type { RunMode, RunSummary, StartRunBody, Task } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { NewTaskDialog } from './new-task-dialog';
import { ReplayPicker } from './replay-picker';
import { RunHistory } from './run-history';

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred.';
}

function hasActiveRun(runs: readonly RunSummary[] | undefined): boolean {
  if (!runs) {
    return false;
  }
  return runs.some(
    (run) => !isFinished(run.status) && run.status !== 'awaiting_approval',
  );
}

export function HomeView(): React.ReactElement {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [chosenTaskId, setChosenTaskId] = useState<string | null>(null);
  const [mode, setMode] = useState<RunMode>('live');
  const [chosenSourceRunId, setChosenSourceRunId] = useState<string | null>(null);

  const tasksQuery = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.getTasks(),
  });

  const runsQuery = useQuery({
    queryKey: ['runs'],
    queryFn: () => api.listRuns(),
    refetchInterval: (query) => (hasActiveRun(query.state.data) ? 3000 : false),
  });

  const startMutation = useMutation({
    mutationFn: (body: StartRunBody) => api.startRun(body),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['runs'] });
      router.push(`/runs/${result.runId}`);
    },
  });

  const tasks: readonly Task[] = tasksQuery.data ?? [];
  const runs: readonly RunSummary[] = runsQuery.data ?? [];
  const selectedTask =
    tasks.find((task) => task.id === chosenTaskId) ?? tasks[0] ?? null;

  const replayableRuns = selectedTask
    ? runs
        .filter((run) => run.taskId === selectedTask.id && isReplayable(run))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        )
    : [];

  const selectedSourceRunId =
    replayableRuns.find((run) => run.id === chosenSourceRunId)?.id ??
    replayableRuns[0]?.id ??
    '';

  const canStart =
    selectedTask !== null &&
    !startMutation.isPending &&
    (mode === 'live' || selectedSourceRunId !== '');

  function selectTask(taskId: string): void {
    setChosenTaskId(taskId);
    setChosenSourceRunId(null);
    startMutation.reset();
  }

  function handleStart(): void {
    if (!selectedTask || !canStart) {
      return;
    }
    const body: StartRunBody =
      mode === 'replay'
        ? { taskId: selectedTask.id, mode: 'replay', sourceRunId: selectedSourceRunId }
        : { taskId: selectedTask.id, mode: 'live' };
    startMutation.mutate(body);
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="tasks-heading" className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 id="tasks-heading" className="text-lg font-medium tracking-tight">
              Tasks
            </h1>
            <p className="text-sm text-muted-foreground">
              Choose a task and start a live run or replay a saved run.
            </p>
          </div>
          <NewTaskDialog onCreated={(task) => selectTask(task.id)} />
        </div>

        {tasksQuery.isLoading ? (
          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            <Skeleton className="h-40 w-full rounded-lg" />
            <Skeleton className="h-40 w-full rounded-lg" />
          </div>
        ) : tasksQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm text-destructive">
              {getErrorMessage(tasksQuery.error)}
            </p>
            <Button variant="outline" size="sm" onClick={() => tasksQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : tasks.length === 0 ? (
          <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
            No tasks yet. Create one with New task.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-2">
              {tasks.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => selectTask(task.id)}
                    aria-pressed={isSelected}
                    className={`rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected
                        ? 'bg-muted font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    }`}
                  >
                    <span className="block truncate">{task.title}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {task.id}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedTask ? (
              <div className="flex flex-col justify-between gap-6 rounded-lg border border-border bg-card p-5">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <h2 className="text-base font-medium text-foreground">
                      {selectedTask.title}
                    </h2>
                    <p className="font-mono text-xs text-muted-foreground">
                      {selectedTask.id}
                    </p>
                  </div>
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground">
                    {selectedTask.spec}
                  </pre>
                </div>

                <div className="space-y-4 border-t border-border pt-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-3">
                      <Switch
                        id="run-mode-switch"
                        checked={mode === 'replay'}
                        onCheckedChange={(checked) => {
                          setMode(checked ? 'replay' : 'live');
                          startMutation.reset();
                        }}
                      />
                      <Label htmlFor="run-mode-switch" className="cursor-pointer">
                        {mode === 'replay' ? 'Replay mode' : 'Live mode'}
                      </Label>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {mode === 'replay'
                        ? 'Replays events from a finished live run without calling the model.'
                        : 'Runs agents against the task and pauses for your review before merging.'}
                    </p>
                  </div>

                  {mode === 'replay' ? (
                    <ReplayPicker
                      runs={replayableRuns}
                      selectedRunId={selectedSourceRunId}
                      onSelect={setChosenSourceRunId}
                      disabled={startMutation.isPending}
                    />
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={handleStart} disabled={!canStart}>
                      {startMutation.isPending ? 'Starting...' : 'Start'}
                    </Button>
                    {startMutation.isError ? (
                      <p role="alert" className="text-sm text-destructive">
                        {getErrorMessage(startMutation.error)}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      <RunHistory
        runs={runs}
        tasks={tasks}
        isLoading={runsQuery.isLoading}
        isError={runsQuery.isError}
        errorMessage={runsQuery.isError ? getErrorMessage(runsQuery.error) : null}
        onRetry={() => {
          void runsQuery.refetch();
        }}
      />
    </div>
  );
}
