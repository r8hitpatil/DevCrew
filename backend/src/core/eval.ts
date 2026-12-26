import { loadConfig } from '../config.js';
import { Orchestrator } from './orchestrator.js';
import { loadTasks } from './tasks.js';
import { OllamaClient } from '../llm/ollama.js';
import { DockerTestRunner } from '../sandbox/runner.js';
import { SqliteStore } from '../store/sqlite.js';

interface EvalTaskResult {
  readonly taskId: string;
  readonly runId: string;
  readonly passed: boolean;
  readonly status: string;
  readonly durationMs: number;
}

async function main(): Promise<void> {
  const runsPerTask = Number.parseInt(process.argv[2] ?? '1', 10);
  const iterations = Number.isFinite(runsPerTask) && runsPerTask > 0 ? runsPerTask : 1;

  const config = loadConfig();
  const tasks = loadTasks(config.demoTasksDir);
  if (tasks.length === 0) {
    console.log('No demo tasks found.');
    return;
  }

  const store = new SqliteStore(config.dbPath);
  const llm = new OllamaClient(config.ollamaUrl);
  const testRunner = new DockerTestRunner({
    image: config.dockerImage,
    memoryLimit: config.dockerMemoryLimit,
    cpuLimit: config.dockerCpuLimit,
    defaultTimeoutMs: config.testTimeoutMs,
  });
  const orchestrator = new Orchestrator({ config, store, llm, testRunner });

  const results: EvalTaskResult[] = [];
  for (const task of tasks) {
    for (let i = 1; i <= iterations; i += 1) {
      const startMs = Date.now();
      const run = orchestrator.startRun(task.id, 'live');
      await orchestrator.waitForRun(run.id);
      const finished = store.getRun(run.id);
      const durationMs = Date.now() - startMs;
      const status = finished?.status ?? 'failed';
      const passed = status === 'awaiting_approval' || status === 'merged';
      results.push({ taskId: task.id, runId: run.id, passed, status, durationMs });
      console.log(
        `[${task.id} #${i}] run=${run.id} status=${status} passed=${passed} time=${(durationMs / 1000).toFixed(2)}s`,
      );
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const totalTimeMs = results.reduce((sum, r) => sum + r.durationMs, 0);
  const avgTimeSec = (totalTimeMs / results.length / 1000).toFixed(2);
  const passRate = ((passedCount / results.length) * 100).toFixed(1);

  console.log(`\nEval summary: ${passedCount}/${results.length} passed (${passRate}%), avg time ${avgTimeSec}s`);
  store.close();
}

main().catch((error: unknown) => {
  console.error('Eval failed:', error);
  process.exit(1);
});
