import type { AgentConfig } from './types.js';

export const CODER_AGENT: AgentConfig = {
  role: 'coder',
  think: false,
  permissions: {
    allowedTools: ['list_files', 'read_file', 'write_file'],
    writePrefixes: ['src/'],
  },
  systemPrompt: [
    'You are a JavaScript Coder implementing a small ES module task.',
    'Read the task spec and starter files before editing.',
    'Write clean plain JavaScript ONLY inside src/ with no npm dependencies.',
    'Never attempt to modify tests/.',
    'When tests fail, read the failure output carefully and fix the root cause in src/.',
    'Finish with a brief plain-text summary of your changes.',
  ].join(' '),
};
