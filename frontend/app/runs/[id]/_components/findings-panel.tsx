import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import type { Finding, HunterKind } from '@/lib/types';

export interface FindingsPanelProps {
  readonly findings: readonly Finding[];
}

const HUNTER_LABELS: Readonly<Record<HunterKind, string>> = {
  logic: 'Logic Hunter',
  security: 'Security Hunter',
  edge: 'Edge Hunter',
};

export function FindingsPanel({ findings }: FindingsPanelProps): React.ReactElement {
  if (findings.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No findings yet. Code review findings will appear here after review.
      </div>
    );
  }

  const ordered = [...findings].sort((a, b) => Number(b.confirmed) - Number(a.confirmed));

  return (
    <ul className="space-y-2">
      {ordered.map((finding, index) => (
        <li
          key={`${finding.hunter}-${finding.confirmed}-${index}`}
          className="rounded-lg border border-border bg-card p-4"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-medium text-muted-foreground">
              {HUNTER_LABELS[finding.hunter]}
            </span>
            <Badge variant={finding.confirmed ? 'destructive' : 'secondary'}>
              {finding.confirmed ? 'Confirmed' : 'Rejected'}
            </Badge>
          </div>
          <p className="text-sm leading-relaxed text-foreground">{finding.description}</p>
        </li>
      ))}
    </ul>
  );
}
