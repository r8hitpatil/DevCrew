import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function runGit(cwd: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function copyStarterWorkspace(starterDir: string, targetDir: string): void {
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });
  fs.cpSync(starterDir, targetDir, { recursive: true });
}

export function initRunRepo(workDir: string, branchName: string): void {
  if (!fs.existsSync(path.join(workDir, '.git'))) {
    runGit(workDir, ['init', '-b', 'main']);
    runGit(workDir, ['config', 'user.name', 'DevCrew Bot']);
    runGit(workDir, ['config', 'user.email', 'devcrew@local']);
    runGit(workDir, ['add', '.']);
    runGit(workDir, ['commit', '-m', 'chore: initial starter workspace']);
  }

  try {
    runGit(workDir, ['checkout', branchName]);
  } catch {
    runGit(workDir, ['checkout', '-b', branchName]);
  }
}

export function getRunDiff(workDir: string): string {
  const trackedDiff = runGit(workDir, ['diff', 'main']);
  const untrackedRaw = runGit(workDir, ['ls-files', '--others', '--exclude-standard']);
  const untrackedFiles = untrackedRaw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (untrackedFiles.length === 0) {
    return trackedDiff;
  }

  const sections: string[] = [];
  if (trackedDiff) sections.push(trackedDiff);

  for (const relPath of untrackedFiles) {
    const fullPath = path.join(workDir, relPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => `+${line}`)
      .join('\n');
    sections.push(
      `diff --git a/${relPath} b/${relPath}\nnew file mode 100644\n--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${content.split('\n').length} @@\n${lines}`,
    );
  }

  return sections.join('\n');
}

export function commitRunChanges(workDir: string, message: string): void {
  const status = runGit(workDir, ['status', '--porcelain']);
  if (!status) return;
  runGit(workDir, ['add', '.']);
  runGit(workDir, ['commit', '-m', message]);
}

export function mergeRunBranch(workDir: string, branchName: string): string {
  commitRunChanges(workDir, `feat(run): apply changes from ${branchName}`);
  const diff = runGit(workDir, ['diff', `main..${branchName}`]);
  runGit(workDir, ['checkout', 'main']);
  runGit(workDir, ['merge', '--no-ff', branchName, '-m', `chore: merge ${branchName}`]);
  return diff;
}
