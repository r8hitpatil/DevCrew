import { buildServer } from './api/server.js';
import { loadConfig } from './config.js';
import { Orchestrator } from './core/orchestrator.js';
import { OllamaClient } from './llm/ollama.js';
import { DockerTestRunner } from './sandbox/runner.js';
import { SqliteStore } from './store/sqlite.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new SqliteStore(config.dbPath);
  const llm = new OllamaClient(config.ollamaUrl);
  const testRunner = new DockerTestRunner({
    image: config.dockerImage,
    memoryLimit: config.dockerMemoryLimit,
    cpuLimit: config.dockerCpuLimit,
    defaultTimeoutMs: config.testTimeoutMs,
  });
  const orchestrator = new Orchestrator({ config, store, llm, testRunner });

  const resumedCount = orchestrator.resumeIncompleteRuns();
  if (resumedCount > 0) {
    console.log(`Resumed ${resumedCount} incomplete run(s) from SQLite.`);
  }

  const server = await buildServer({ config, store, orchestrator });

  const shutdown = async (): Promise<void> => {
    await server.close();
    store.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await server.listen({ port: config.port, host: config.host });
  console.log(`DevCrew backend listening on http://${config.host}:${config.port}`);
}

main().catch((error: unknown) => {
  console.error('Failed to start DevCrew backend:', error);
  process.exit(1);
});
