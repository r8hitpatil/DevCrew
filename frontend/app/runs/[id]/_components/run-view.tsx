'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, type ReactElement } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError, api } from '@/lib/api';
import { statusLabel } from '@/lib/run/format';
import { useRunStore } from '@/lib/run/store';
import { ApprovalBar } from './approval-bar';
import { DiffPanel } from './diff-panel';
import { FindingsPanel } from './findings-panel';
import { LiveLog } from './live-log';
import { PlanPanel } from './plan-panel';
import { RunTimeline } from './run-timeline';
import { TestPanel } from './test-panel';
import { useRunStream } from './use-run-stream';

export function RunView(props: { readonly runId: string }): ReactElement {
  const { runId } = props;
  const queryClient = useQueryClient();

  const runQuery = useQuery({
    queryKey: ['run', runId],
    queryFn: () => api.getRun(runId),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 404) {
        return false;
      }
      return failureCount < 2;
    },
  });

  useRunStream(runId, runQuery.isSuccess);

  const live = useRunStore((state) => state.live);
  const connection = useRunStore((state) => state.connection);
  const storeRunId = useRunStore((state) => state.runId);
  const isCurrentLive = storeRunId === runId;

  const liveStatus = isCurrentLive ? live.status : null;
  const liveTestRunCount = isCurrentLive ? live.testRuns.length : 0;
  const prevRefetchKey = useRef<string>('');

  useEffect(() => {
    if (!isCurrentLive || !runQuery.isSuccess) {
      return;
    }
    const key = `${liveStatus ?? ''}:${liveTestRunCount}`;
    if (prevRefetchKey.current === '') {
      prevRefetchKey.current = key;
      return;
    }
    if (prevRefetchKey.current !== key) {
      prevRefetchKey.current = key;
      void queryClient.invalidateQueries({ queryKey: ['run', runId] });
    }
  }, [isCurrentLive, liveStatus, liveTestRunCount, queryClient, runId, runQuery.isSuccess]);

  if (runQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  if (runQuery.isError) {
    const isNotFound = runQuery.error instanceof ApiError && runQuery.error.status === 404;
    const message =
      runQuery.error instanceof Error ? runQuery.error.message : 'Failed to load run.';
    return (
      <div className="space-y-4">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{isNotFound ? 'Run not found' : 'Could not load run'}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/" />}>
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Back to home
          </Button>
          {!isNotFound && (
            <Button variant="secondary" size="sm" onClick={() => void runQuery.refetch()}>
              Retry
            </Button>
          )}
        </div>
      </div>
    );
  }

  const run = runQuery.data;
  if (!run) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">Run not found.</p>
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/" />}>
          <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
          Back to home
        </Button>
      </div>
    );
  }

  const effectiveStatus = (isCurrentLive ? live.status : null) ?? run.status;
  const effectiveFindings =
    isCurrentLive && live.events.length > 0 ? live.findings : run.findings;
  const effectiveEvents = isCurrentLive ? live.events : [];
  const effectiveTestRuns = isCurrentLive ? live.testRuns : [];
  const effectiveRound = isCurrentLive ? live.round : 1;
  const effectiveLastActiveStatus = isCurrentLive ? live.lastActiveStatus : null;
  const effectiveFailureReason = isCurrentLive ? live.failureReason : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="/" />} className="-ml-2">
            <ArrowLeft className="mr-1 h-3.5 w-3.5" />
            Runs
          </Button>
          <h1 className="font-mono text-base font-semibold tracking-tight truncate">
            {run.taskId}
          </h1>
          <span className="font-mono text-xs text-muted-foreground">{run.id}</span>
          {run.mode === 'replay' && (
            <Badge variant="outline" className="font-mono text-xs border-amber-500/50 text-amber-400">
              Replay
            </Badge>
          )}
        </div>
        <Badge variant={effectiveStatus === 'failed' ? 'destructive' : 'secondary'} className="font-mono text-xs">
          {statusLabel(effectiveStatus)}
        </Badge>
      </div>

      {effectiveFailureReason && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Run failed</AlertTitle>
          <AlertDescription className="font-mono text-xs break-words">
            {effectiveFailureReason}
          </AlertDescription>
        </Alert>
      )}

      <RunTimeline
        status={effectiveStatus}
        lastActiveStatus={effectiveLastActiveStatus}
        round={effectiveRound}
      />

      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <LiveLog events={effectiveEvents} connection={isCurrentLive ? connection : 'connecting'} />

        <div className="rounded-lg border border-border bg-card p-4 min-w-0">
          <Tabs defaultValue="plan" className="w-full">
            <TabsList className="mb-3 w-full grid grid-cols-4">
              <TabsTrigger value="plan" className="text-xs">
                Plan
              </TabsTrigger>
              <TabsTrigger value="tests" className="text-xs">
                Tests
              </TabsTrigger>
              <TabsTrigger value="findings" className="text-xs">
                Findings
              </TabsTrigger>
              <TabsTrigger value="diff" className="text-xs">
                Diff
              </TabsTrigger>
            </TabsList>
            <TabsContent value="plan" className="mt-0">
              <PlanPanel plan={run.plan} />
            </TabsContent>
            <TabsContent value="tests" className="mt-0">
              <TestPanel testRuns={effectiveTestRuns} fallbackOutput={run.testOutput} />
            </TabsContent>
            <TabsContent value="findings" className="mt-0">
              <FindingsPanel findings={effectiveFindings} />
            </TabsContent>
            <TabsContent value="diff" className="mt-0">
              <DiffPanel diff={run.diff} />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <ApprovalBar runId={run.id} mode={run.mode} status={effectiveStatus} />
    </div>
  );
}
