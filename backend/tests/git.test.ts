import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import {
  copyStarterWorkspace,
  getRunDiff,
  initRunRepo,
  mergeRunBranch,
} from '../src/core/git.js';

test('git workflow initializes run branch, computes diff, and merges on approve', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-git-'));
  const starter = path.join(root, 'starter');
  const workDir = path.join(root, 'run-1');

  try {
    fs.mkdirSync(path.join(starter, 'src'), { recursive: true });
    fs.writeFileSync(path.join(starter, 'src', 'slugify.js'), 'export function slugify() { return ""; }\n');

    copyStarterWorkspace(starter, workDir);
    initRunRepo(workDir, 'run/run-1');

    fs.writeFileSync(
      path.join(workDir, 'src', 'slugify.js'),
      'export function slugify(text) { return String(text).toLowerCase(); }\n',
    );
    fs.writeFileSync(path.join(workDir, 'extra.txt'), 'hello\n');

    const diff = getRunDiff(workDir);
    assert.match(diff, /toLowerCase/);
    assert.match(diff, /extra\.txt/);

    const mergedDiff = mergeRunBranch(workDir, 'run/run-1');
    assert.match(mergedDiff, /toLowerCase/);

    const currentBranch = execFileSync('git', ['branch', '--show-current'], {
      cwd: workDir,
      encoding: 'utf8',
    }).trim();
    assert.equal(currentBranch, 'main');
    assert.match(fs.readFileSync(path.join(workDir, 'src', 'slugify.js'), 'utf8'), /toLowerCase/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
