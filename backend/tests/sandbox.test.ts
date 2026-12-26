import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildDockerArgs, discoverTestFiles, DockerTestRunner } from '../src/sandbox/runner.js';

test('buildDockerArgs enforces network none, read-only mount, memory, cpu, and pids limits', () => {
  const args = buildDockerArgs({
    containerName: 'devcrew-test-abc',
    workspaceDir: path.join(os.tmpdir(), 'ws'),
    image: 'node:24-alpine',
    memoryLimit: '256m',
    cpuLimit: '1',
    testFiles: ['tests/acceptance/slugify.test.js'],
  });

  assert.ok(args.includes('--rm'));
  assert.ok(args.includes('--read-only'));
  assert.ok(args.includes('none') && args[args.indexOf('--network') + 1] === 'none');
  assert.equal(args[args.indexOf('--memory') + 1], '256m');
  assert.equal(args[args.indexOf('--cpus') + 1], '1');
  assert.equal(args[args.indexOf('--pids-limit') + 1], '64');
  assert.ok(args[args.indexOf('-v') + 1]?.endsWith(':/workspace:ro'));
  assert.equal(args[args.indexOf('-w') + 1], '/workspace');
  assert.ok(args.includes('node:24-alpine'));
  assert.equal(args.at(-3), 'node');
  assert.equal(args.at(-2), '--test');
  assert.equal(args.at(-1), 'tests/acceptance/slugify.test.js');
});

test('discoverTestFiles finds only test files inside the target subdir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-discover-'));
  try {
    fs.mkdirSync(path.join(dir, 'tests', 'acceptance'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests', 'extra'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tests', 'acceptance', 'a.test.js'), '');
    fs.writeFileSync(path.join(dir, 'tests', 'acceptance', 'helper.js'), '');
    fs.writeFileSync(path.join(dir, 'tests', 'extra', 'b.test.js'), '');

    const acceptance = discoverTestFiles(dir, 'tests/acceptance');
    assert.deepEqual(acceptance, ['tests/acceptance/a.test.js']);

    const extra = discoverTestFiles(dir, 'tests/extra');
    assert.deepEqual(extra, ['tests/extra/b.test.js']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DockerTestRunner reports error cleanly when no test files exist', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-empty-tests-'));
  try {
    const runner = new DockerTestRunner({
      image: 'node:24-alpine',
      memoryLimit: '256m',
      cpuLimit: '1',
      defaultTimeoutMs: 5000,
    });
    const result = await runner.runTests({ workspaceDir: dir, testSubdir: 'tests/acceptance' });
    assert.equal(result.passed, false);
    assert.match(result.output, /No test files found/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
