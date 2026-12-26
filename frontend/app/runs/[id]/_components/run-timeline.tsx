import { CheckCircle2, Circle, CircleDot, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { statusLabel } from '@/lib/run/format';
import type { RunStatus } from '@/lib/types';

const TIMELINE_STEPS: readonly RunStatus[] = [
  'queued',
  'planning',
  'testing',
  'coding',
  'verifying',
  'reviewing',
  'awaiting_approval',
  'merged',
];

type StepState = 'done' | 'current' | 'failed' | 'upcoming';

function getStepState(
  stepIndex: number,
  status: RunStatus,
  lastActiveStatus: RunStatus | null,
): StepState {
  if (status === 'failed') {
    const failedIndex = lastActiveStatus === null ? 0 : TIMELINE_STEPS.indexOf(lastActiveStatus);
    const activeIndex = failedIndex >= 0 ? failedIndex : 0;
    if (stepIndex < activeIndex) {
      return 'done';
    }
    if (stepIndex === activeIndex) {
      return 'failed';
    }
    return 'upcoming';
  }

  const currentIndex = TIMELINE_STEPS.indexOf(status);
  if (currentIndex < 0) {
    return 'upcoming';
  }
  if (status === 'merged') {
    return 'done';
  }
  if (stepIndex < currentIndex) {
    return 'done';
  }
  if (stepIndex === currentIndex) {
    return 'current';
  }
  return 'upcoming';
}

function StepIcon(props: { readonly state: StepState }): React.ReactElement {
  switch (props.state) {
    case 'done':
      return <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />;
    case 'current':
      return <CircleDot className="size-4 shrink-0 text-foreground" aria-hidden="true" />;
    case 'failed':
      return <XCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />;
    case 'upcoming':
      return <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  }
}

const STEP_STATE_LABELS: Readonly<Record<StepState, string>> = {
  done: 'done',
  current: 'current',
  failed: 'failed',
  upcoming: 'upcoming',
};

export function RunTimeline(props: {
  readonly status: RunStatus;
  readonly lastActiveStatus: RunStatus | null;
  readonly round: number;
}): React.ReactElement {
  const { status, lastActiveStatus, round } = props;

  return (
    <section
      aria-label="Run progress"
      className="rounded-lg border border-border bg-card p-3"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Progress
        </h2>
        {round >= 2 ? (
          <Badge variant="outline">Round {round}</Badge>
        ) : null}
      </div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {TIMELINE_STEPS.map((step, index) => {
          const state = getStepState(index, status, lastActiveStatus);
          const containerClass =
            state === 'failed'
              ? 'border-destructive/50 bg-destructive/10 text-destructive'
              : state === 'current'
                ? 'border-primary/60 bg-muted text-foreground'
                : state === 'done'
                  ? 'border-border bg-background text-foreground'
                  : 'border-border/60 bg-background/40 text-muted-foreground';

          return (
            <li
              key={step}
              aria-current={state === 'current' || state === 'failed' ? 'step' : undefined}
              className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs ${containerClass}`}
            >
              <StepIcon state={state} />
              <div className="min-w-0">
                <div className="truncate font-medium">{statusLabel(step)}</div>
                <div className="text-[11px] text-muted-foreground">
                  {STEP_STATE_LABELS[state]}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
