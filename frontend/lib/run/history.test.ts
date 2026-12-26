import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunSummary } from '../types';
import { isFinished, isReplayable } from './history';

function makeSummary(overrides: Partial<RunSummary>): RunSummary {
  return {
    id: 'run-1',
    taskId: 'slugify',
    mode: 'live',
    status: 'awaiting_approval',
    round: 1,
    failedTestRuns: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('history helpers', () => {
  it('marks only live awaiting_approval or merged runs as replayable', () => {
    assert.equal(isReplayable(makeSummary({ mode: 'live', status: 'awaiting_approval' })), true);
    assert.equal(isReplayable(makeSummary({ mode: 'live', status: 'merged' })), true);
    assert.equal(isReplayable(makeSummary({ mode: 'live', status: 'failed' })), false);
    assert.equal(isReplayable(makeSummary({ mode: 'live', status: 'coding' })), false);
    assert.equal(isReplayable(makeSummary({ mode: 'replay', status: 'awaiting_approval' })), false);
    assert.equal(isReplayable(makeSummary({ mode: 'replay', status: 'merged' })), false);
  });

  it('marks only merged and failed as finished', () => {
    assert.equal(isFinished('merged'), true);
    assert.equal(isFinished('failed'), true);
    assert.equal(isFinished('awaiting_approval'), false);
    assert.equal(isFinished('queued'), false);
    assert.equal(isFinished('coding'), false);
  });
});
