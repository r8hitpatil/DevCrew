import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(currentDir, '..');
const repoRoot = path.resolve(backendRoot, '..');

export interface AppConfig {
  readonly port: number;
  readonly host: string;
  readonly corsOrigin: string;
  readonly ollamaUrl: string;
  readonly modelName: string;
  readonly contextSize: number;
  readonly dockerImage: string;
  readonly dockerMemoryLimit: string;
  readonly dockerCpuLimit: string;
  readonly testTimeoutMs: number;
  readonly maxToolSteps: number;
  readonly maxCodingAttempts: number;
  readonly maxBugFixRounds: number;
  readonly runsDir: string;
  readonly demoTasksDir: string;
  readonly dbPath: string;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const base: AppConfig = {
    port: parsePositiveInt(process.env.PORT, 4000),
    host: process.env.HOST ?? '127.0.0.1',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    ollamaUrl: (process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    modelName: process.env.MODEL_NAME ?? 'qwen3.5:4b',
    contextSize: parsePositiveInt(process.env.CONTEXT_SIZE, 16384),
    dockerImage: process.env.DOCKER_IMAGE ?? 'node:24-alpine',
    dockerMemoryLimit: process.env.DOCKER_MEMORY_LIMIT ?? '256m',
    dockerCpuLimit: process.env.DOCKER_CPU_LIMIT ?? '1',
    testTimeoutMs: parsePositiveInt(process.env.TEST_TIMEOUT_MS, 15000),
    maxToolSteps: parsePositiveInt(process.env.MAX_TOOL_STEPS, 12),
    maxCodingAttempts: parsePositiveInt(process.env.MAX_CODING_ATTEMPTS, 3),
    maxBugFixRounds: parsePositiveInt(process.env.MAX_BUG_FIX_ROUNDS, 1),
    runsDir: process.env.RUNS_DIR ?? path.join(backendRoot, 'runs'),
    demoTasksDir: process.env.DEMO_TASKS_DIR ?? path.join(repoRoot, 'demo-tasks'),
    dbPath: process.env.DB_PATH ?? path.join(backendRoot, 'data', 'devcrew.sqlite'),
  };

  return { ...base, ...overrides };
}
