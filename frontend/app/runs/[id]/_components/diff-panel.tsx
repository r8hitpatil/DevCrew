import * as React from 'react';
import { parseDiff, type DiffLineKind } from '@/lib/run/parse-diff';

export interface DiffPanelProps {
  readonly diff: string;
}

const LINE_CLASSES: Readonly<Record<DiffLineKind, string>> = {
  hunk: 'bg-muted/60 text-muted-foreground',
  add: 'bg-emerald-500/10 text-emerald-400',
  del: 'bg-destructive/10 text-destructive',
  context: 'text-foreground',
};

export function DiffPanel({ diff }: DiffPanelProps): React.ReactElement {
  const files = parseDiff(diff);

  if (files.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No diff yet. File changes will appear here after coding.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {files.map((file) => (
        <section
          key={file.path}
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
            <span className="font-mono text-xs font-medium text-foreground break-all">
              {file.path}
            </span>
            <span className="flex shrink-0 items-center gap-2 font-mono text-xs">
              <span className="text-emerald-400">+{file.additions}</span>
              <span className="text-destructive">-{file.deletions}</span>
            </span>
          </header>
          <div className="overflow-x-auto">
            <pre className="min-w-max py-2 font-mono text-xs leading-5">
              {file.lines.map((line, index) => (
                <div
                  key={`${file.path}-${index}`}
                  className={`px-3 whitespace-pre ${LINE_CLASSES[line.kind]}`}
                >
                  {line.text}
                </div>
              ))}
            </pre>
          </div>
        </section>
      ))}
    </div>
  );
}
