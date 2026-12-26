import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunEvent } from '../types';
import { applyRunEvent, initialRunLiveState } from './reducer';

function statusEvent(seq: number, status: Extract<RunEvent, { type: 'status.changed' }>['data']['status']): RunEvent {
  return {
    runId: 'run-1',
    seq,
    time: '2026-01-01T00:00:00.000Z',
    type: 'status.changed',
    agent: null,
    data: { status },
  };
}

function testEvent(seq: number, passed: boolean, output: string, attempt: number): RunEvent {
  return {
    runId: 'run-1',
    seq,
    time: '2026-01-01T00:00:00.000Z',
    type: 'tests.finished',
    agent: 'coder',
    data: { passed, output, attempt },
  };
}

function findingEvent(
  seq: number,
  hunter: 'logic' | 'security' | 'edge',
  description: string,
  confirmed: boolean,
): RunEvent {
  return {
    runId: 'run-1',
    seq,
    time: '2026-01-01T00:00:00.000Z',
    type: 'finding.reported',
    agent: 'lead_review',
    data: { hunter, description, confirmed },
  };
}

describe('applyRunEvent', () => {
  it('ignores duplicate or out-of-order events with seq <= lastSeq', () => {
    const first = applyRunEvent(initialRunLiveState, statusEvent(1, 'planning'));
    const sameSeq = applyRunEvent(first, statusEvent(1, 'coding'));
    const olderSeq = applyRunEvent(first, statusEvent(0, 'failed'));

    assert.equal(sameSeq, first);
    assert.equal(olderSeq, first);
  });

  it('tracks bug-fix round test attempts and findings', () => {
    let state = initialRunLiveState;
    state = applyRunEvent(state, statusEvent(1, 'planning'));
    state = applyRunEvent(state, testEvent(2, false, 'FAIL first', 1));
    state = applyRunEvent(state, testEvent(3, true, 'PASS second', 2));
    state = applyRunEvent(state, statusEvent(4, 'reviewing'));
    state = applyRunEvent(state, findingEvent(5, 'edge', 'Empty string not handled', true));
    state = applyRunEvent(state, findingEvent(6, 'logic', 'Minor style issue', false));

    assert.equal(state.round, 1);
    assert.equal(state.testRuns.length, 2);
    assert.equal(state.testRuns[0].passed, false);
    assert.equal(state.testRuns[1].passed, true);
    assert.equal(state.findings.length, 2);
    assert.equal(state.status, 'reviewing');
    assert.equal(state.lastActiveStatus, 'reviewing');
  });

  it('clears findings when entering reviewing again', () => {
    let state = initialRunLiveState;
    state = applyRunEvent(state, statusEvent(1, 'reviewing'));
    state = applyRunEvent(state, findingEvent(2, 'edge', 'Old finding', true));
    state = applyRunEvent(state, statusEvent(3, 'reviewing'));

    assert.deepEqual(state.findings, []);
  });

  it('increments round on awaiting_approval -> planning and ignores repeated planning', () => {
    let state = initialRunLiveState;
    state = applyRunEvent(state, statusEvent(1, 'planning'));
    state = applyRunEvent(state, testEvent(2, true, 'PASS', 1));
    state = applyRunEvent(state, findingEvent(3, 'security', 'Issue', false));
    state = applyRunEvent(state, statusEvent(4, 'awaiting_approval'));
    state = applyRunEvent(state, statusEvent(5, 'planning'));
    state = applyRunEvent(state, statusEvent(6, 'planning'));

    assert.equal(state.round, 2);
    assert.deepEqual(state.testRuns, []);
    assert.deepEqual(state.findings, []);
    assert.equal(state.failureReason, null);
  });

  it('preserves lastActiveStatus on run.failed and status failed', () => {
    let state = initialRunLiveState;
    state = applyRunEvent(state, statusEvent(1, 'coding'));
    state = applyRunEvent(state, {
      runId: 'run-1',
      seq: 2,
      time: '2026-01-01T00:00:00.000Z',
      type: 'run.failed',
      agent: null,
      data: { reason: 'Container timed out' },
    });
    state = applyRunEvent(state, statusEvent(3, 'failed'));

    assert.equal(state.status, 'failed');
    assert.equal(state.lastActiveStatus, 'coding');
    assert.equal(state.failureReason, 'Container timed out');
  });
});
