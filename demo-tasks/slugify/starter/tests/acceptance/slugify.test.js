import assert from 'node:assert/strict';
import test from 'node:test';
import { slugify } from '../../src/slugify.js';

test('converts words and spaces to a lowercase hyphenated slug', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
  assert.equal(slugify('  Multiple   Spaces  '), 'multiple-spaces');
});

test('removes punctuation, collapses hyphens, and handles empty input', () => {
  assert.equal(slugify('Clean, URLs!! 2026---'), 'clean-urls-2026');
  assert.equal(slugify('   '), '');
});
