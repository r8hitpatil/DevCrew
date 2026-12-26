import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface TestRunRequest {
  readonly workspaceDir: string;
  readonly testSubdir?: string;
  readonly timeoutMs?: number;
  readonly extraTestFile?: {
    readonly relativePath: string;
    readonly content: string;
  };
}

export interface TestRunResult {
  readonly passed: boolean;
  readonly exitCode: number | null;
  readonly output: string;
  readonly timedOut: boolean;
  readonly durationMs: number;
}

export interface TestRunner {
  runTests(request: TestRunRequest): Promise<TestRunResult>;
}

export interface DockerRunnerOptions {
  readonly image: string;
  readonly memoryLimit: string;
  readonly cpuLimit: string;
  readonly defaultTimeoutMs: number;
}

export function discoverTestFiles(workspaceDir: string, subdir: string): string[] {
  const targetDir = path.join(workspaceDir, subdir);
  if (!fs.existsSync(targetDir)) {
    return [];
  }
  const files: string[] = [];
  const walk = (dir: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith('.test.js') || entry.name.endsWith('.test.mjs')) {
        files.push(path.relative(workspaceDir, fullPath).replace(/\\/g, '/'));
      }
    }
  };
  walk(targetDir);
  return files;
}

export function buildDockerArgs(params: {
  readonly containerName: string;
  readonly workspaceDir: string;
  readonly image: string;
  readonly memoryLimit: string;
  readonly cpuLimit: string;
  readonly testFiles: readonly string[];
}): string[] {
  return [
    'run',
    '--rm',
    '--name',
    params.containerName,
    '--network',
    'none',
    '--read-only',
    '--memory',
    params.memoryLimit,
    '--cpus',
    params.cpuLimit,
    '--pids-limit',
    '64',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=64m',
    '-v',
    `${path.resolve(params.workspaceDir)}:/workspace:ro`,
    '-w',
    '/workspace',
    params.image,
    'node',
    '--test',
    ...params.testFiles,
  ];
}

function copyDirSync(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export class DockerTestRunner implements TestRunner {
  private readonly options: DockerRunnerOptions;

  constructor(options: DockerRunnerOptions) {
    this.options = options;
  }

  async runTests(request: TestRunRequest): Promise<TestRunResult> {
    const startMs = Date.now();
    const timeoutMs = request.timeoutMs ?? this.options.defaultTimeoutMs;
    let mountDir = path.resolve(request.workspaceDir);
    let tempDir: string | null = null;

    try {
      let testFiles: string[];
      if (request.extraTestFile) {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devcrew-repro-'));
        copyDirSync(mountDir, tempDir);
        const rel = request.extraTestFile.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
        const destFile = path.resolve(tempDir, rel);
        const relativeCheck = path.relative(tempDir, destFile);
        if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
          throw new Error(`Invalid repro test path: ${request.extraTestFile.relativePath}`);
        }
        fs.mkdirSync(path.dirname(destFile), { recursive: true });
        fs.writeFileSync(destFile, request.extraTestFile.content, 'utf8');
        mountDir = tempDir;
        testFiles = [rel];
      } else {
        const subdir = request.testSubdir ?? 'tests/acceptance';
        testFiles = discoverTestFiles(mountDir, subdir);
      }

      if (testFiles.length === 0) {
        return {
          passed: false,
          exitCode: 1,
          output: `No test files found in ${request.testSubdir ?? 'tests/acceptance'}`,
          timedOut: false,
          durationMs: Date.now() - startMs,
        };
      }

      const containerName = `devcrew-test-${crypto.randomUUID().slice(0, 12)}`;
      const args = buildDockerArgs({
        containerName,
        workspaceDir: mountDir,
        image: this.options.image,
        memoryLimit: this.options.memoryLimit,
        cpuLimit: this.options.cpuLimit,
        testFiles,
      });

      return await new Promise<TestRunResult>((resolve) => {
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        let timedOut = false;
        let settled = false;

        const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });

        const finish = (exitCode: number | null, extraMessage?: string): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const stdout = Buffer.concat(stdoutChunks).toString('utf8');
          const stderr = Buffer.concat(stderrChunks).toString('utf8');
          const parts = [stdout, stderr, extraMessage ?? ''].filter((part) => part.length > 0);
          resolve({
            passed: !timedOut && exitCode === 0,
            exitCode,
            output: parts.join('\n').trim(),
            timedOut,
            durationMs: Date.now() - startMs,
          });
        };

        const timer = setTimeout(() => {
          timedOut = true;
          const killer = spawn('docker', ['kill', containerName], { stdio: 'ignore' });
          killer.on('error', () => {
            // Ignore docker kill errors if container already exited.
          });
          child.kill('SIGKILL');
          finish(null, `Test run timed out after ${timeoutMs}ms`);
        }, timeoutMs);

        child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
        child.on('error', (error) => {
          finish(null, `Failed to start Docker: ${error.message}`);
        });
        child.on('close', (code) => {
          finish(code);
        });
      });
    } finally {
      if (tempDir) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    }
  }
}
