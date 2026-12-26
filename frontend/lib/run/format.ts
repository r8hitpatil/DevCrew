import type { AgentRole, RunStatus } from '../types';

const ROLE_LABELS: Readonly<Record<AgentRole, string>> = {
  lead_plan: 'Lead (Plan)',
  test_writer: 'Test Writer',
  coder: 'Coder',
  hunter_logic: 'Logic Hunter',
  hunter_security: 'Security Hunter',
  hunter_edge: 'Edge Hunter',
  lead_review: 'Lead (Review)',
};

const STATUS_LABELS: Readonly<Record<RunStatus, string>> = {
  queued: 'Queued',
  planning: 'Planning',
  testing: 'Testing',
  coding: 'Coding',
  verifying: 'Verifying',
  reviewing: 'Reviewing',
  awaiting_approval: 'Awaiting approval',
  merged: 'Merged',
  failed: 'Failed',
};

export function roleLabel(role: AgentRole | null): string {
  if (role === null) {
    return 'System';
  }
  return ROLE_LABELS[role];
}

export function statusLabel(status: RunStatus): string {
  return STATUS_LABELS[status];
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const dayMonth = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${dayMonth}, ${time}`;
}

function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (match && match[1] !== undefined) {
    return match[1].trim();
  }
  return trimmed;
}

export function formatAgentSummary(raw: string): string {
  const cleaned = stripCodeFence(raw);
  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return raw;
    }
    const record = parsed as Readonly<Record<string, unknown>>;
    if (Array.isArray(record.plan)) {
      return `Planned ${record.plan.length} steps`;
    }
    if (Array.isArray(record.findings)) {
      return `Reported ${record.findings.length} possible issues`;
    }
    if (typeof record.summary === 'string') {
      return record.summary;
    }
    return raw;
  } catch {
    return raw;
  }
}
