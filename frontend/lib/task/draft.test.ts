import assert from 'node:assert/strict';
import test from 'node:test';
import { createMockApi } from '../api/mock';
import { buildCreateTaskBody, describeValue, parseExampleValue, suggestFunctionName } from './draft';

test('parseExampleValue reads JSON values and keeps everything else as text', () => {
  assert.equal(parseExampleValue('hello world'), 'hello world');
  assert.equal(parseExampleValue('  padded '), '  padded ');
  assert.equal(parseExampleValue('42'), 42);
  assert.equal(parseExampleValue('"42"'), '42');
  assert.equal(parseExampleValue('""'), '');
  assert.equal(parseExampleValue('true'), true);
  assert.equal(parseExampleValue('null'), null);
  assert.deepEqual(parseExampleValue('[1, "a"]'), [1, 'a']);
  assert.equal(parseExampleValue('[1, 2'), '[1, 2');
});

test('describeValue names the type a value will be tested as', () => {
  assert.equal(describeValue('hello'), 'text');
  assert.equal(describeValue('""'), 'empty text');
  assert.equal(describeValue('42'), 'number');
  assert.equal(describeValue('false'), 'true/false');
  assert.equal(describeValue('null'), 'null');
  assert.equal(describeValue('[1]'), 'list');
  assert.equal(describeValue('{"a":1}'), 'object');
});

test('suggestFunctionName turns a title into a camelCase name', () => {
  assert.equal(suggestFunctionName('Reverse words'), 'reverseWords');
  assert.equal(suggestFunctionName('  Count  the Items! '), 'countTheItems');
  assert.equal(suggestFunctionName('2 sum'), 'sum');
  assert.equal(suggestFunctionName('!!!'), '');
  assert.ok(suggestFunctionName('word '.repeat(30)).length <= 40);
});

test('buildCreateTaskBody converts examples and reports the blank one', () => {
  const draft = {
    title: 'Reverse words',
    description: 'Reverse the order.',
    functionName: 'reverseWords',
    examples: [
      { id: 1, input: 'a b', output: 'b a' },
      { id: 2, input: '""', output: '""' },
    ],
  };
  assert.deepEqual(buildCreateTaskBody(draft), {
    title: 'Reverse words',
    description: 'Reverse the order.',
    functionName: 'reverseWords',
    examples: [
      { input: 'a b', output: 'b a' },
      { input: '', output: '' },
    ],
  });
  assert.throws(
    () => buildCreateTaskBody({ ...draft, examples: [{ id: 1, input: 'a', output: ' ' }] }),
    /Example 1/,
  );
});

test('mock api lists a created task and refuses a duplicate', async () => {
  const api = createMockApi();
  const body = {
    title: 'Reverse words',
    description: 'Reverse the order.',
    functionName: 'reverseWords',
    examples: [
      { input: 'a b', output: 'b a' },
      { input: '', output: '' },
    ],
  };
  const created = await api.createTask(body);
  assert.equal(created.id, 'reverse-words');
  assert.deepEqual((await api.getTasks()).map((task) => task.id), ['reverse-words', 'slugify']);
  await assert.rejects(api.createTask(body), /already exists/);
});
