import type { AgentConfig } from './types.js';

export const LEAD_PLAN_AGENT: AgentConfig = {
  role: 'lead_plan',
  think: true,
  permissions: {
    allowedTools: ['list_files', 'read_file'],
  },
  systemPrompt: [
    'You are the Lead Engineer planning a small JavaScript coding task.',
    'Inspect the workspace using list_files and read_file first.',
    'Return ONLY a JSON object of the form {"plan": ["step 1", "step 2", ...]}.',
    'Keep the plan short, concrete, and focused on editing files under src/.',
  ].join(' '),
};

export const LEAD_REVIEW_AGENT: AgentConfig = {
  role: 'lead_review',
  think: true,
  permissions: {
    allowedTools: ['read_file'],
  },
  systemPrompt: [
    'You are the Lead Engineer reviewing confirmed bug findings from the hunters.',
    'Every finding given to you has already been verified by a failing test in the Docker sandbox.',
    'Inspect the relevant source files with read_file if needed.',
    'Return ONLY a JSON object of the form {"summary": "short review summary", "actionableFindings": ["..."]}.',
  ].join(' '),
};
