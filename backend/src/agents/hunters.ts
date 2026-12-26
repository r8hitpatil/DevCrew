import type { HunterKind } from '../types.js';
import type { AgentConfig } from './types.js';

function buildHunterPrompt(kind: HunterKind, focus: string): string {
  return [
    `You are the ${kind} bug hunter reviewing a plain JavaScript implementation.`,
    `Focus specifically on: ${focus}.`,
    'Use list_files and read_file to inspect src/ and tests/.',
    'For every suspected bug, write a standalone Node.js test using `node:test` and `node:assert/strict` that reproduces the failure against `../src/...` (assume your test file is placed in `tests/repro.test.js`).',
    'Return ONLY a JSON object of the form:',
    '{"findings":[{"description":"short bug description","reproTest":"import assert from \\"node:assert/strict\\"; ..."}]}',
    'If you find no bugs, return {"findings":[]}.',
  ].join(' ');
}

export const HUNTER_AGENTS: Readonly<Record<HunterKind, AgentConfig>> = {
  logic: {
    role: 'hunter_logic',
    think: false,
    permissions: {
      allowedTools: ['list_files', 'read_file'],
    },
    systemPrompt: buildHunterPrompt(
      'logic',
      'incorrect output, missed requirements, broken transformations, or wrong return values',
    ),
  },
  security: {
    role: 'hunter_security',
    think: false,
    permissions: {
      allowedTools: ['list_files', 'read_file'],
    },
    systemPrompt: buildHunterPrompt(
      'security',
      'unsafe regexes/ReDoS, injection risks, prototype pollution, or unsafe input handling',
    ),
  },
  edge: {
    role: 'hunter_edge',
    think: false,
    permissions: {
      allowedTools: ['list_files', 'read_file'],
    },
    systemPrompt: buildHunterPrompt(
      'edge',
      'empty strings, whitespace-only strings, unicode, repeated punctuation, null/undefined, or boundary inputs',
    ),
  },
};
