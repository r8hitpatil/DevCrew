import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDiff } from './parse-diff';

describe('parseDiff', () => {
  it('returns an empty array for an empty diff', () => {
    assert.deepEqual(parseDiff(''), []);
    assert.deepEqual(parseDiff('   \n  '), []);
  });

  it('parses a new file diff', () => {
    const diff = [
      'diff --git a/src/slugify.ts b/src/slugify.ts',
      'new file mode 100644',
      'index 0000000..1111111',
      '--- /dev/null',
      '+++ b/src/slugify.ts',
      '@@ -0,0 +1,3 @@',
      '+export function slugify(input: string): string {',
      '+  return input.trim().toLowerCase();',
      '+}',
    ].join('\n');

    const files = parseDiff(diff);
    assert.equal(files.length, 1);
    assert.equal(files[0].path, 'src/slugify.ts');
    assert.equal(files[0].additions, 3);
    assert.equal(files[0].deletions, 0);
    assert.deepEqual(files[0].lines[0], { kind: 'hunk', text: '@@ -0,0 +1,3 @@' });
    assert.deepEqual(files[0].lines[1], {
      kind: 'add',
      text: '+export function slugify(input: string): string {',
    });
  });

  it('counts added lines starting with ++ as additions after the first hunk header', () => {
    const diff = [
      'diff --git a/src/counter.ts b/src/counter.ts',
      '--- a/src/counter.ts',
      '+++ b/src/counter.ts',
      '@@ -1,2 +1,2 @@',
      '-count = count + 1;',
      '+++count;',
      ' return count;',
    ].join('\n');

    const files = parseDiff(diff);
    assert.equal(files.length, 1);
    assert.equal(files[0].additions, 1);
    assert.equal(files[0].deletions, 1);
    assert.deepEqual(files[0].lines[1], { kind: 'del', text: '-count = count + 1;' });
    assert.deepEqual(files[0].lines[2], { kind: 'add', text: '+++count;' });
    assert.deepEqual(files[0].lines[3], { kind: 'context', text: ' return count;' });
  });
});
