import * as React from 'react';

export interface PlanPanelProps {
  readonly plan: readonly string[];
}

export function PlanPanel({ plan }: PlanPanelProps): React.ReactElement {
  if (plan.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No plan yet. Steps will appear here after the lead agent finishes planning.
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
        {plan.map((step, index) => (
          <li key={`${index}-${step.slice(0, 24)}`} className="leading-relaxed">
            {step}
          </li>
        ))}
      </ol>
    </div>
  );
}
