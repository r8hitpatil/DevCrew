'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api, ApiError } from '@/lib/api';
import type { RunMode, RunStatus } from '@/lib/types';

export interface ApprovalBarProps {
  readonly runId: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'Request failed.';
}

export function ApprovalBar({
  runId,
  mode,
  status,
}: ApprovalBarProps): React.ReactElement {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [comment, setComment] = React.useState('');

  const approveMutation = useMutation({
    mutationFn: async (): Promise<void> => {
      await api.approveRun(runId);
    },
    onSuccess: async (): Promise<void> => {
      await queryClient.invalidateQueries({ queryKey: ['run', runId] });
      await queryClient.invalidateQueries({ queryKey: ['runs'] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (reason: string): Promise<void> => {
      await api.rejectRun(runId, { comment: reason });
    },
    onSuccess: async (): Promise<void> => {
      setDialogOpen(false);
      setComment('');
      await queryClient.invalidateQueries({ queryKey: ['run', runId] });
      await queryClient.invalidateQueries({ queryKey: ['runs'] });
    },
  });

  if (mode === 'replay') {
    return (
      <div className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        Replay runs cannot be approved.
      </div>
    );
  }

  const isPending = approveMutation.isPending || rejectMutation.isPending;
  const canAct = mode === 'live' && status === 'awaiting_approval' && !isPending;
  const trimmedComment = comment.trim();

  function handleRejectSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (trimmedComment.length === 0 || isPending) {
      return;
    }
    rejectMutation.mutate(trimmedComment);
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">Approval</p>
        {approveMutation.isError && (
          <p className="text-xs text-destructive" role="alert">
            {getErrorMessage(approveMutation.error)}
          </p>
        )}
        {!approveMutation.isError && status !== 'awaiting_approval' && (
          <p className="text-xs text-muted-foreground">
            Available when the run is awaiting approval.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!canAct}
          onClick={(): void => {
            rejectMutation.reset();
            setDialogOpen(true);
          }}
        >
          Reject
        </Button>
        <Button
          type="button"
          disabled={!canAct}
          onClick={(): void => {
            approveMutation.mutate();
          }}
        >
          {approveMutation.isPending ? 'Approving...' : 'Approve'}
        </Button>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject run</DialogTitle>
            <DialogDescription>
              Explain what needs to change so the agents can start another round.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRejectSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`reject-comment-${runId}`}>Comment</Label>
              <Textarea
                id={`reject-comment-${runId}`}
                value={comment}
                onChange={(event): void => setComment(event.target.value)}
                placeholder="Describe the required changes..."
                rows={4}
                disabled={rejectMutation.isPending}
              />
            </div>

            {rejectMutation.isError && (
              <p className="text-xs text-destructive" role="alert">
                {getErrorMessage(rejectMutation.error)}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={rejectMutation.isPending}
                onClick={(): void => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={trimmedComment.length === 0 || isPending}
              >
                {rejectMutation.isPending ? 'Rejecting...' : 'Send rejection'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
