import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { CreateTaskBody, JsonValue, Task } from '../types.js';

// Words JavaScript modules cannot use as a function name, plus file names Windows refuses.
const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'arguments', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'eval', 'export', 'extends', 'false', 'finally', 'for',
  'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'null',
  'package', 'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this',
  'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
  'assert', 'test',
  'aux', 'con', 'nul', 'prn',
]);
const WINDOWS_DEVICE_PATTERN = /^(com|lpt)\d$/i;

export const createTaskBodySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Title is required')
    .max(80, 'Title must be 80 characters or fewer')
    .regex(/^[^\r\n]*$/, 'Title must be a single line'),
  description: z
    .string()
    .trim()
    .min(1, 'Description is required')
    .max(2000, 'Description must be 2000 characters or fewer'),
  functionName: z
    .string()
    .regex(
      /^[a-z][A-Za-z0-9]{0,39}$/,
      'Function name must start with a lowercase letter and use only letters and numbers (40 at most)',
    )
    .refine((name) => !RESERVED_NAMES.has(name) && !WINDOWS_DEVICE_PATTERN.test(name), {
      message: 'Function name is a reserved word',
    }),
  examples: z
    .array(z.object({ input: z.json(), output: z.json() }))
    .min(2, 'Add at least 2 examples')
    .max(10, 'Use 10 examples or fewer')
    .refine(
      (examples) =>
        new Set(examples.map((example) => JSON.stringify(example.input))).size === examples.length,
      { message: 'Two examples use the same input' },
    ),
});

export class TaskExistsError extends Error {
  constructor(taskId: string) {
    super(`Task already exists: ${taskId}`);
    this.name = 'TaskExistsError';
  }
}

function toKebabCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

function formatCall(functionName: string, input: JsonValue): string {
  return `${functionName}(${JSON.stringify(input)})`;
}

function buildSpec(taskId: string, body: CreateTaskBody): string {
  const { title, description, functionName, examples } = body;
  return [
    `# ${title}`,
    '',
    description.replace(/\r\n/g, '\n'),
    '',
    '## Requirements',
    `- Implement \`${functionName}(input)\` in \`src/${taskId}.js\`.`,
    `- Export it as a named ES module function.`,
    '',
    '## Examples',
    ...examples.map(
      ({ input, output }) => `- \`${formatCall(functionName, input)}\` → \`${JSON.stringify(output)}\``,
    ),
    '',
    '## Rules',
    '- Only edit files inside `src/`.',
    '- Do not add npm dependencies.',
    '- Acceptance tests in `tests/acceptance/` are read-only and decide pass or fail.',
    '',
  ].join('\n');
}

function buildAcceptanceTests(taskId: string, body: CreateTaskBody): string {
  const { functionName, examples } = body;
  const cases = examples.map(({ input, output }, index) =>
    [
      `test('example ${index + 1}', () => {`,
      `  assert.deepEqual(${formatCall(functionName, input)}, ${JSON.stringify(output)});`,
      '});',
      '',
    ].join('\n'),
  );
  return [
    "import assert from 'node:assert/strict';",
    "import test from 'node:test';",
    `import { ${functionName} } from '../../src/${taskId}.js';`,
    '',
    cases.join('\n'),
  ].join('\n');
}

function buildPackageJson(taskId: string): string {
  const manifest = {
    name: `${taskId}-task`,
    version: '1.0.0',
    private: true,
    type: 'module',
    scripts: { test: 'node --test tests/acceptance/*.test.js' },
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function reserveTaskDir(taskDir: string, taskId: string): void {
  try {
    fs.mkdirSync(taskDir);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new TaskExistsError(taskId);
    }
    throw error;
  }
}

export function createTask(demoTasksDir: string, body: CreateTaskBody): Task {
  const taskId = toKebabCase(body.functionName);
  const taskDir = path.join(demoTasksDir, taskId);
  const starterDir = path.join(taskDir, 'starter');
  const acceptanceDir = path.join(starterDir, 'tests', 'acceptance');
  const spec = buildSpec(taskId, body);

  fs.mkdirSync(demoTasksDir, { recursive: true });
  reserveTaskDir(taskDir, taskId);

  try {
    fs.mkdirSync(path.join(starterDir, 'src'), { recursive: true });
    fs.mkdirSync(acceptanceDir, { recursive: true });
    fs.writeFileSync(path.join(starterDir, 'package.json'), buildPackageJson(taskId));
    fs.writeFileSync(
      path.join(starterDir, 'src', `${taskId}.js`),
      `export function ${body.functionName}(input) {\n  return undefined;\n}\n`,
    );
    fs.writeFileSync(path.join(acceptanceDir, `${taskId}.test.js`), buildAcceptanceTests(taskId, body));
    // Written last because a folder without spec.md is not listed as a task.
    fs.writeFileSync(path.join(taskDir, 'spec.md'), spec);
  } catch (error) {
    fs.rmSync(taskDir, { recursive: true, force: true });
    throw error;
  }

  return { id: taskId, title: body.title, spec };
}
