import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runAgentLoop } from '../src/core/agent-loop.js';
import { FakeLlmClient } from '../src/llm/fake.js';
import { executeFileTool } from '../src/tools/file-tools.js';

function makeTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-agent-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tests', 'acceptance'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'slugify.js'), 'export function slugify() { return ""; }\n');
  fs.writeFileSync(path.join(dir, 'tests', 'acceptance', 'slugify.test.js'), '// protected\n');
  return dir;
}

test('agent loop writes a file inside src/ with the fake model', async () => {
  const workspace = makeTempWorkspace();
  try {
    const llm = new FakeLlmClient([
      {
        toolCalls: [
          {
            name: 'list_files',
            arguments: { path: '.' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'write_file',
            arguments: {
              path: 'src/slugify.js',
              content: 'export function slugify(text) { return String(text).trim().toLowerCase(); }\n',
            },
          },
        ],
      },
      {
        content: 'Implemented slugify',
      },
    ]);

    const toolEvents: Array<{ tool: string; path: string }> = [];
    const result = await runAgentLoop({
      llm,
      model: 'qwen3.5:4b',
      numCtx: 16384,
      think: false,
      systemPrompt: 'You are a coder.',
      userPrompt: 'Implement slugify.',
      workspaceDir: workspace,
      permissions: {
        allowedTools: ['list_files', 'read_file', 'write_file'],
        writePrefixes: ['src/'],
      },
      maxToolSteps: 12,
      onToolCalled: (tool, filePath) => toolEvents.push({ tool, path: filePath }),
    });

    assert.equal(result.content, 'Implemented slugify');
    assert.equal(result.toolStepsUsed, 2);
    assert.equal(result.hitStepLimit, false);
    assert.deepEqual(toolEvents, [
      { tool: 'list_files', path: '.' },
      { tool: 'write_file', path: 'src/slugify.js' },
    ]);
    assert.match(
      fs.readFileSync(path.join(workspace, 'src', 'slugify.js'), 'utf8'),
      /toLowerCase/,
    );
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test('file tools refuse traversal, absolute paths, and acceptance test writes', () => {
  const workspace = makeTempWorkspace();
  try {
    const perms = {
      allowedTools: ['list_files', 'read_file', 'write_file'] as const,
      writePrefixes: ['src/'],
    };

    const traversal = executeFileTool(
      workspace,
      { name: 'read_file', arguments: { path: '../secret.txt' } },
      perms,
    );
    assert.equal(traversal.isError, true);
    assert.match(traversal.output, /traversal/i);

    const absolute = executeFileTool(
      workspace,
      { name: 'read_file', arguments: { path: path.join(workspace, 'src', 'slugify.js') } },
      perms,
    );
    assert.equal(absolute.isError, true);
    assert.match(absolute.output, /absolute/i);

    const acceptanceWrite = executeFileTool(
      workspace,
      {
        name: 'write_file',
        arguments: { path: 'tests/acceptance/slugify.test.js', content: 'hacked' },
      },
      {
        allowedTools: ['write_file'],
        writePrefixes: ['tests/'],
      },
    );
    assert.equal(acceptanceWrite.isError, true);
    assert.match(acceptanceWrite.output, /acceptance tests are read-only/i);

    const outsidePrefix = executeFileTool(
      workspace,
      {
        name: 'write_file',
        arguments: { path: 'tests/extra/new.test.js', content: 'nope' },
      },
      perms,
    );
    assert.equal(outsidePrefix.isError, true);
    assert.match(outsidePrefix.output, /restricted/i);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test('agent loop stops when maxToolSteps is reached', async () => {
  const workspace = makeTempWorkspace();
  try {
    const llm = new FakeLlmClient([
      { toolCalls: [{ name: 'list_files', arguments: { path: '.' } }] },
      { toolCalls: [{ name: 'list_files', arguments: { path: '.' } }] },
      { toolCalls: [{ name: 'list_files', arguments: { path: '.' } }] },
    ]);

    const result = await runAgentLoop({
      llm,
      model: 'qwen3.5:4b',
      numCtx: 16384,
      think: false,
      systemPrompt: 'Loop forever.',
      userPrompt: 'List files.',
      workspaceDir: workspace,
      permissions: { allowedTools: ['list_files'] },
      maxToolSteps: 2,
    });

    assert.equal(result.hitStepLimit, true);
    assert.equal(result.toolStepsUsed, 2);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
