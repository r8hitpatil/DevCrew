import * as React from 'react';
import { CheckCircle2Icon, XCircleIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { TestRun } from '@/lib/run/reducer';

export interface TestPanelProps {
  readonly testRuns: readonly TestRun[];
  readonly fallbackOutput: string;
}

export function TestPanel({
  testRuns,
  fallbackOutput,
}: TestPanelProps): React.ReactElement {
  if (testRuns.length === 0) {
    if (fallbackOutput.trim().length > 0) {
      return (
        <div className="rounded-lg border border-border bg-card p-4">
          <pre className="overflow-x-auto rounded-md bg-muted/50 p-3 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-words">
            {fallbackOutput}
          </pre>
        </div>
      );
    }

    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No test runs yet. Test attempts and output will appear here.
      </div>
    );
  }

  const newestSeq = testRuns[testRuns.length - 1]?.seq;

  return (
    <div className="space-y-2">
      {testRuns.map((run, index) => {
        const isNewest = run.seq === newestSeq;
        return (
          <details
            key={run.seq}
            open={isNewest}
            className="group rounded-lg border border-border bg-card"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <div className="flex items-center gap-2">
                {run.passed ? (
                  <CheckCircle2Icon className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                ) : (
                  <XCircleIcon className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                )}
                <span>Test run {index + 1}</span>
              </div>
              <Badge variant={run.passed ? 'secondary' : 'destructive'}>
                {run.passed ? 'Passed' : 'Failed'}
              </Badge>
            </summary>
            <div className="border-t border-border p-3">
              <pre className="max-h-96 overflow-auto rounded-md bg-muted/50 p-3 font-mono text-xs leading-relaxed text-foreground whitespace-pre-wrap break-words">
                {run.output.trim().length > 0 ? run.output : '(no output)'}
              </pre>
            </div>
          </details>
        );
      })}
    </div>
  );
}
