'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { ConnectionState } from '@/lib/api';
import { formatAgentSummary, formatTime, roleLabel, statusLabel } from '@/lib/run/format';
import type { RunEvent } from '@/lib/types';

const CONNECTION_LABELS: Readonly<Record<ConnectionState, string>> = {
  connecting: 'Connecting',
  open: 'Live',
  reconnecting: 'Reconnecting',
  closed: 'Closed',
};

const SUMMARY_CLAMP_LENGTH = 160;
const BOTTOM_THRESHOLD_PX = 32;

function AgentFinishedLine(props: {
  readonly summary: string;
  readonly tokens: number;
  readonly tokensPerSecond: number;
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false);
  const formatted = formatAgentSummary(props.summary);
  const isLong = formatted.length > SUMMARY_CLAMP_LENGTH || formatted.includes('\n');

  return (
    <div className="min-w-0 flex-1 space-y-1">
      <div className={isLong && !expanded ? 'line-clamp-2 break-words' : 'whitespace-pre-wrap break-words'}>
        {formatted}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>{props.tokens} tokens</span>
        <span>{props.tokensPerSecond.toFixed(1)} tok/s</span>
        {isLong ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function EventContent(props: { readonly event: RunEvent }): React.ReactElement {
  const { event } = props;

  switch (event.type) {
    case 'status.changed':
      return (
        <span className="min-w-0 flex-1 break-words">
          Status changed to <span className="font-medium text-foreground">{statusLabel(event.data.status)}</span>
        </span>
      );
    case 'agent.started':
      return (
        <span className="min-w-0 flex-1 break-words">
          Started {roleLabel(event.data.role)}
        </span>
      );
    case 'agent.tool_called':
      return (
        <span className="min-w-0 flex-1 break-words">
          Called <span className="text-foreground">{event.data.tool}</span> on{' '}
          <span className="text-foreground">{event.data.path}</span>
        </span>
      );
    case 'agent.finished':
      return (
        <AgentFinishedLine
          summary={event.data.summary}
          tokens={event.data.tokens}
          tokensPerSecond={event.data.tokensPerSecond}
        />
      );
    case 'tests.finished':
      return (
        <span className="min-w-0 flex-1 break-words">
          Tests attempt {event.data.attempt}:{' '}
          <span className={event.data.passed ? 'text-primary' : 'text-destructive'}>
            {event.data.passed ? 'passed' : 'failed'}
          </span>
        </span>
      );
    case 'finding.reported':
      return (
        <span className="min-w-0 flex-1 break-words">
          [{event.data.hunter}] {event.data.confirmed ? 'Confirmed' : 'Rejected'}:{' '}
          {event.data.description}
        </span>
      );
    case 'run.failed':
      return (
        <span className="min-w-0 flex-1 break-words text-destructive">
          Run failed: {event.data.reason}
        </span>
      );
  }
}

export function LiveLog(props: {
  readonly events: readonly RunEvent[];
  readonly connection: ConnectionState;
}): React.ReactElement {
  const { events, connection } = props;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (el === null || !atBottom) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [events.length, atBottom]);

  function handleScroll(): void {
    const el = scrollRef.current;
    if (el === null) {
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAtBottom(distanceFromBottom < BOTTOM_THRESHOLD_PX);
  }

  function jumpToLatest(): void {
    const el = scrollRef.current;
    if (el !== null) {
      el.scrollTop = el.scrollHeight;
    }
    setAtBottom(true);
  }

  return (
    <section
      aria-label="Live agent log"
      className="relative flex min-h-0 flex-col rounded-lg border border-border bg-card"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Activity log
        </h2>
        <Badge variant={connection === 'open' ? 'secondary' : 'outline'}>
          {CONNECTION_LABELS[connection]}
        </Badge>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="max-h-[32rem] min-h-64 overflow-y-auto font-mono text-xs"
      >
        {events.length === 0 ? (
          <div className="p-4 text-muted-foreground">
            Waiting for run events.
          </div>
        ) : (
          <ol className="divide-y divide-border/60">
            {events.map((event) => (
              <li
                key={event.seq}
                className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-start sm:gap-3"
              >
                <span className="shrink-0 text-muted-foreground">
                  {formatTime(event.time)}
                </span>
                <span className="shrink-0 text-foreground sm:w-28 sm:truncate">
                  {roleLabel(event.agent)}
                </span>
                <EventContent event={event} />
              </li>
            ))}
          </ol>
        )}
      </div>

      {!atBottom && events.length > 0 ? (
        <div className="absolute right-3 bottom-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={jumpToLatest}
          >
            <ArrowDown className="size-3.5" aria-hidden="true" />
            Jump to latest
          </Button>
        </div>
      ) : null}
    </section>
  );
}
