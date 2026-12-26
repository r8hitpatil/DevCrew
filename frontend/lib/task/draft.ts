import type { CreateTaskBody, JsonValue } from '../types';

export interface ExampleDraft {
  readonly id: number;
  readonly input: string;
  readonly output: string;
}

export interface TaskDraft {
  readonly title: string;
  readonly description: string;
  readonly functionName: string;
  readonly examples: readonly ExampleDraft[];
}

const MAX_FUNCTION_NAME_LENGTH = 40;

export function parseExampleValue(text: string): JsonValue {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

export function describeValue(text: string): string {
  const value = parseExampleValue(text);
  if (value === null) return 'null';
  if (value === '') return 'empty text';
  if (Array.isArray(value)) return 'list';
  switch (typeof value) {
    case 'string':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'true/false';
    default:
      return 'object';
  }
}

export function suggestFunctionName(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/^[^a-z]+/, '')
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');
  return words
    .map((word, index) => (index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join('')
    .slice(0, MAX_FUNCTION_NAME_LENGTH);
}

export function buildCreateTaskBody(draft: TaskDraft): CreateTaskBody {
  const blankIndex = draft.examples.findIndex(
    ({ input, output }) => input.trim() === '' || output.trim() === '',
  );
  if (blankIndex !== -1) {
    throw new Error(`Example ${blankIndex + 1} needs an input and an output. Type "" for empty text.`);
  }
  return {
    title: draft.title,
    description: draft.description,
    functionName: draft.functionName,
    examples: draft.examples.map(({ input, output }) => ({
      input: parseExampleValue(input),
      output: parseExampleValue(output),
    })),
  };
}
