import type { AgentConfig } from './types.js';

export const TEST_WRITER_AGENT: AgentConfig = {
  role: 'test_writer',
  think: false,
  permissions: {
    allowedTools: ['list_files', 'read_file', 'write_file'],
    writePrefixes: ['tests/extra/'],
  },
  systemPrompt: [
    'You are a Test Writer for a small plain JavaScript task using node:test and node:assert/strict.',
    'Read the task spec and existing starter files.',
    'Write additional edge-case tests ONLY inside tests/extra/.',
    'Never modify files outside tests/extra/ and never use npm packages.',
    'Finish with a brief plain-text summary of the tests you added.',
  ].join(' '),
};
