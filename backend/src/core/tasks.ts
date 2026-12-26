import fs from 'node:fs';
import path from 'node:path';
import type { Task } from '../types.js';

export interface LoadedTask extends Task {
  readonly starterDir: string;
}

function extractTitle(taskId: string, spec: string): string {
  const match = /^#\s+(.+)$/m.exec(spec);
  if (match && match[1]) {
    return match[1].trim();
  }
  return taskId;
}

export function loadTasks(demoTasksDir: string): LoadedTask[] {
  if (!fs.existsSync(demoTasksDir)) {
    return [];
  }

  const entries = fs.readdirSync(demoTasksDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  const tasks: LoadedTask[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const taskDir = path.join(demoTasksDir, entry.name);
    const specPath = path.join(taskDir, 'spec.md');
    const starterDir = path.join(taskDir, 'starter');
    if (!fs.existsSync(specPath) || !fs.existsSync(starterDir)) continue;

    const spec = fs.readFileSync(specPath, 'utf8');
    tasks.push({
      id: entry.name,
      title: extractTitle(entry.name, spec),
      spec,
      starterDir,
    });
  }

  return tasks;
}

export function findTask(demoTasksDir: string, taskId: string): LoadedTask | null {
  return loadTasks(demoTasksDir).find((task) => task.id === taskId) ?? null;
}
