import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatAgentSummary, formatDateTime, formatTime, roleLabel, statusLabel } from './format';

describe('format helpers', () => {
  it('maps agent roles and statuses to readable labels', () => {
    assert.equal(roleLabel('lead_plan'), 'Lead (Plan)');
    assert.equal(roleLabel('hunter_security'), 'Security Hunter');
    assert.equal(roleLabel(null), 'System');
    assert.equal(statusLabel('awaiting_approval'), 'Awaiting approval');
    assert.equal(statusLabel('merged'), 'Merged');
  });

  it('formats valid ISO timestamps and passes through invalid values', () => {
    const formatted = formatTime('2026-01-01T12:34:56.000Z');
    assert.match(formatted, /\d{2}:\d{2}:\d{2}/);
    assert.equal(formatTime('not-a-date'), 'not-a-date');
  });

  it('formats date and time with day, short month, and HH:mm', () => {
    const formatted = formatDateTime('2026-01-05T12:34:56.000Z');
    assert.match(formatted, /\d{1,2}\s+[A-Za-z]{3},\s+\d{2}:\d{2}/);
    assert.equal(formatDateTime('not-a-date'), 'not-a-date');
  });

  it('formats agent summary JSON inside or outside code fences', () => {
    assert.equal(
      formatAgentSummary('```json\n{"plan":["a","b","c"]}\n```'),
      'Planned 3 steps',
    );
    assert.equal(
      formatAgentSummary('{"findings":[{"id":1},{"id":2}]}'),
      'Reported 2 possible issues',
    );
    assert.equal(
      formatAgentSummary('{"summary":"Implemented slugify helper"}'),
      'Implemented slugify helper',
    );
    assert.equal(formatAgentSummary('Plain summary text'), 'Plain summary text');
  });
});
