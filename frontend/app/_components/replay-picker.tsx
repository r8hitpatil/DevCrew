'use client';

import type { RunSummary } from '@/lib/types';
import { formatDateTime, statusLabel } from '@/lib/run/format';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export interface ReplayPickerProps {
  readonly runs: readonly RunSummary[];
  readonly selectedRunId: string;
  readonly onSelect: (runId: string) => void;
  readonly disabled?: boolean;
}

function formatRunOption(run: RunSummary): string {
  const failedLabel = `${run.failedTestRuns} failed`;
  return `${formatDateTime(run.createdAt)} · ${statusLabel(run.status)} · ${failedLabel}`;
}

export function ReplayPicker({
  runs,
  selectedRunId,
  onSelect,
  disabled = false,
}: ReplayPickerProps): React.ReactElement {
  if (runs.length === 0) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor="replay-run-select">Run to replay</Label>
        <p className="text-sm text-muted-foreground">
          A live run must finish first before you can replay this task.
        </p>
      </div>
    );
  }

  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? runs[0];

  return (
    <div className="space-y-1.5">
      <Label htmlFor="replay-run-select">Run to replay</Label>
      <Select
        value={selectedRunId}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            onSelect(value);
          }
        }}
        disabled={disabled}
      >
        <SelectTrigger id="replay-run-select" className="w-full max-w-md font-mono text-xs">
          <SelectValue>
            {selectedRun ? formatRunOption(selectedRun) : 'Select a run'}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {runs.map((run) => (
            <SelectItem key={run.id} value={run.id} className="font-mono text-xs">
              {formatRunOption(run)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
