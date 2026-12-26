import crypto from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import { CODER_AGENT } from '../agents/coder.js';
import { HUNTER_AGENTS } from '../agents/hunters.js';
import { LEAD_PLAN_AGENT, LEAD_REVIEW_AGENT } from '../agents/lead.js';
import { TEST_WRITER_AGENT } from '../agents/test-writer.js';
import type { AgentConfig } from '../agents/types.js';
import type { AppConfig } from '../config.js';
import type { LlmClient } from '../llm/types.js';
import { discoverTestFiles, type TestRunner } from '../sandbox/runner.js';
import type { SqliteStore } from '../store/sqlite.js';
import type {
  AgentRole,
  EventDataMap,
  Finding,
  HunterKind,
  RunEvent,
  RunEventType,
  RunMode,
  RunRecord,
  RunStatus,
} from '../types.js';
import { runAgentLoop } from './agent-loop.js';
import { commitRunChanges, copyStarterWorkspace, getRunDiff, initRunRepo, mergeRunBranch } from './git.js';
import { findTask, type LoadedTask } from './tasks.js';

export type EventListener = (event: RunEvent) => void;

const planSchema = z.object({
  plan: z.array(z.string().min(1)).min(1),
});

const hunterOutputSchema = z.object({
  findings: z.array(
    z.object({
      description: z.string().min(1),
      reproTest: z.string().min(1),
    }),
  ),
});

const leadReviewSchema = z.object({
  summary: z.string().min(1),
  actionableFindings: z.array(z.string()).optional(),
});

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

function parsePlan(raw: string): string[] {
  const jsonText = extractJsonObject(raw);
  try {
    const parsed: unknown = JSON.parse(jsonText);
    const result = planSchema.safeParse(parsed);
    if (result.success) {
      return result.data.plan.map((step) => step.trim());
    }
  } catch {
    // Fall through to plain line parsing of the model's actual output.
  }

  return raw
    .split('\n')
    .map((line) => line.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((line) => line.length > 0);
}

function parseHunterFindings(raw: string): Array<{ description: string; reproTest: string }> {
  const jsonText = extractJsonObject(raw);
  try {
    const parsed: unknown = JSON.parse(jsonText);
    const result = hunterOutputSchema.safeParse(parsed);
    if (result.success) {
      return result.data.findings;
    }
  } catch {
    // Model did not return valid JSON findings; treat as no structured findings.
  }
  return [];
}

function parseLeadReviewSummary(raw: string): string {
  const jsonText = extractJsonObject(raw);
  try {
    const parsed: unknown = JSON.parse(jsonText);
    const result = leadReviewSchema.safeParse(parsed);
    if (result.success) {
      return result.data.summary;
    }
  } catch {
    // Use raw text if not valid JSON.
  }
  return raw.trim() || 'Review completed.';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface OrchestratorOptions {
  readonly config: AppConfig;
  readonly store: SqliteStore;
  readonly llm: LlmClient;
  readonly testRunner: TestRunner;
  readonly replayDelayMs?: number;
}

export class Orchestrator {
  private readonly config: AppConfig;
  private readonly store: SqliteStore;
  private readonly llm: LlmClient;
  private readonly testRunner: TestRunner;
  private readonly replayDelayMs: number;
  private readonly listeners = new Map<string, Set<EventListener>>();
  private readonly activeRuns = new Map<string, Promise<void>>();

  constructor(options: OrchestratorOptions) {
    this.config = options.config;
    this.store = options.store;
    this.llm = options.llm;
    this.testRunner = options.testRunner;
    this.replayDelayMs = options.replayDelayMs ?? 150;
  }

  subscribe(runId: string, listener: EventListener): () => void {
    let set = this.listeners.get(runId);
    if (!set) {
      set = new Set();
      this.listeners.set(runId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(runId);
      }
    };
  }

  waitForRun(runId: string): Promise<void> {
    return this.activeRuns.get(runId) ?? Promise.resolve();
  }

  private emit<T extends RunEventType>(
    runId: string,
    type: T,
    agent: AgentRole | null,
    data: EventDataMap[T],
  ): RunEvent<T> {
    const event = this.store.appendEvent(runId, type, agent, data);
    const set = this.listeners.get(runId);
    if (set) {
      for (const listener of set) {
        listener(event);
      }
    }
    return event;
  }

  private setStatus(runId: string, status: RunStatus): void {
    this.store.updateRun(runId, { status });
    this.emit(runId, 'status.changed', null, { status });
  }

  private failRun(runId: string, reason: string): void {
    this.store.updateRun(runId, { status: 'failed' });
    this.emit(runId, 'run.failed', null, { reason });
    this.emit(runId, 'status.changed', null, { status: 'failed' });
  }

  private async runAgent(
    runId: string,
    agent: AgentConfig,
    workspaceDir: string,
    userPrompt: string,
  ): Promise<{ content: string; tokens: number; tokensPerSecond: number }> {
    this.emit(runId, 'agent.started', agent.role, { role: agent.role });
    const result = await runAgentLoop({
      llm: this.llm,
      model: this.config.modelName,
      numCtx: this.config.contextSize,
      think: agent.think,
      systemPrompt: agent.systemPrompt,
      userPrompt,
      workspaceDir,
      permissions: agent.permissions,
      maxToolSteps: this.config.maxToolSteps,
      onToolCalled: (tool, filePath) => {
        this.emit(runId, 'agent.tool_called', agent.role, { tool, path: filePath });
      },
    });
    const summary = result.content.trim() || `${agent.role} completed in ${result.toolStepsUsed} tool step(s).`;
    this.emit(runId, 'agent.finished', agent.role, {
      summary,
      tokens: result.totalTokens,
      tokensPerSecond: result.tokensPerSecond,
    });
    return {
      content: result.content,
      tokens: result.totalTokens,
      tokensPerSecond: result.tokensPerSecond,
    };
  }

  private findReplaySource(taskId: string, sourceRunId?: string): RunRecord {
    if (!sourceRunId) {
      const latest = this.store.findLatestSavedLiveRun(taskId);
      if (!latest) {
        throw new Error(`No saved live run available to replay for task: ${taskId}`);
      }
      return latest;
    }

    const sourceRun = this.store.getRun(sourceRunId);
    if (!sourceRun) {
      throw new Error(`Run not found: ${sourceRunId}`);
    }
    if (sourceRun.taskId !== taskId) {
      throw new Error(`Run ${sourceRunId} does not belong to task ${taskId}`);
    }
    if (sourceRun.mode !== 'live') {
      throw new Error(`Run ${sourceRunId} is not a live run and cannot be replayed`);
    }
    if (sourceRun.status !== 'awaiting_approval' && sourceRun.status !== 'merged') {
      throw new Error(`Run ${sourceRunId} cannot be replayed in status "${sourceRun.status}"`);
    }
    return sourceRun;
  }

  // The model serves one agent at a time, so only one live run may work at once.
  // Runs left unfinished by another process are ignored: they are not working here.
  private assertNoWorkingLiveRun(): void {
    const working = this.store.listIncompleteRuns().find((run) => this.activeRuns.has(run.id));
    if (working) {
      throw new Error(`Live run ${working.id} is still working. Wait for it to finish first.`);
    }
  }

  startRun(taskId: string, mode: RunMode, sourceRunId?: string): RunRecord {
    const task = findTask(this.config.demoTasksDir, taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const runId = crypto.randomUUID().slice(0, 8);

    if (mode === 'replay') {
      const sourceRun = this.findReplaySource(taskId, sourceRunId);
      const record = this.store.createRun({
        id: runId,
        taskId,
        mode: 'replay',
        status: 'queued',
        branchName: sourceRun.branchName,
        workDir: sourceRun.workDir,
        sourceRunId: sourceRun.id,
      });
      const promise = this.executeReplay(record, sourceRun).finally(() => {
        this.activeRuns.delete(runId);
      });
      this.activeRuns.set(runId, promise);
      return record;
    }

    this.assertNoWorkingLiveRun();

    const workDir = `${this.config.runsDir}/${runId}`.replace(/\\/g, '/');
    const branchName = `run/${runId}`;
    copyStarterWorkspace(task.starterDir, workDir);
    initRunRepo(workDir, branchName);

    const record = this.store.createRun({
      id: runId,
      taskId,
      mode: 'live',
      status: 'queued',
      branchName,
      workDir,
    });
    this.emit(runId, 'status.changed', null, { status: 'queued' });

    const promise = this.executePipeline(record, task).finally(() => {
      this.activeRuns.delete(runId);
    });
    this.activeRuns.set(runId, promise);
    return record;
  }

  private async executeReplay(replayRun: RunRecord, sourceRun: RunRecord): Promise<void> {
    const savedEvents = this.store.getEvents(sourceRun.id);
    for (const saved of savedEvents) {
      if (this.replayDelayMs > 0) {
        await sleep(this.replayDelayMs);
      }
      this.emit(replayRun.id, saved.type, saved.agent, saved.data);
    }
    this.store.updateRun(replayRun.id, {
      status: sourceRun.status,
      plan: sourceRun.plan,
      diff: sourceRun.diff,
      testOutput: sourceRun.testOutput,
      findings: sourceRun.findings,
    });
  }

  private async executePipeline(run: RunRecord, task: LoadedTask): Promise<void> {
    const runId = run.id;
    try {
      const rejectionContext = run.rejectionComment
        ? `\n\nReviewer rejection comment from previous round:\n${run.rejectionComment}`
        : '';

      // 1. Planning
      this.setStatus(runId, 'planning');
      const planResult = await this.runAgent(
        runId,
        LEAD_PLAN_AGENT,
        run.workDir,
        `Task spec:\n${task.spec}${rejectionContext}`,
      );
      const plan = parsePlan(planResult.content);
      this.store.updateRun(runId, { plan });

      // 2. Test writer (extra tests only; never fails the run)
      this.setStatus(runId, 'testing');
      await this.runAgent(
        runId,
        TEST_WRITER_AGENT,
        run.workDir,
        `Task spec:\n${task.spec}\n\nPlan:\n${plan.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
      );

      let confirmedFindings: Finding[] = [];
      let allFindings: Finding[] = [];
      let lastTestOutput = '';
      let bugFixRound = 0;

      while (true) {
        // 3. Coding + Verifying loop (up to maxCodingAttempts)
        let testsPassed = false;
        for (let attempt = 1; attempt <= this.config.maxCodingAttempts; attempt += 1) {
          this.setStatus(runId, 'coding');
          const failureContext =
            attempt > 1 && lastTestOutput
              ? `\n\nPrevious acceptance test failure (attempt ${attempt - 1}):\n${lastTestOutput}`
              : '';
          const bugFixContext =
            confirmedFindings.length > 0
              ? `\n\nConfirmed bugs to fix:\n${confirmedFindings
                  .map((f) => `- [${f.hunter}] ${f.description}`)
                  .join('\n')}`
              : '';

          await this.runAgent(
            runId,
            CODER_AGENT,
            run.workDir,
            [
              `Task spec:\n${task.spec}`,
              `Plan:\n${plan.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
              rejectionContext,
              failureContext,
              bugFixContext,
            ]
              .filter((part) => part.trim().length > 0)
              .join('\n\n'),
          );

          this.setStatus(runId, 'verifying');
          const acceptanceResult = await this.testRunner.runTests({
            workspaceDir: run.workDir,
            testSubdir: 'tests/acceptance',
            timeoutMs: this.config.testTimeoutMs,
          });
          lastTestOutput = acceptanceResult.output;

          // Run extra tests if present and append note without affecting pass/fail.
          const extraFiles = discoverTestFiles(run.workDir, 'tests/extra');
          if (extraFiles.length > 0) {
            const extraResult = await this.testRunner.runTests({
              workspaceDir: run.workDir,
              testSubdir: 'tests/extra',
              timeoutMs: this.config.testTimeoutMs,
            });
            lastTestOutput = `${lastTestOutput}\n\n[Extra tests (non-blocking): ${
              extraResult.passed ? 'passed' : 'failed'
            }]\n${extraResult.output}`.trim();
          }

          this.store.updateRun(runId, { testOutput: lastTestOutput });
          this.emit(runId, 'tests.finished', null, {
            passed: acceptanceResult.passed,
            output: lastTestOutput,
            attempt,
          });

          if (acceptanceResult.passed) {
            testsPassed = true;
            break;
          }
        }

        if (!testsPassed) {
          this.failRun(
            runId,
            `Acceptance tests failed after ${this.config.maxCodingAttempts} coding attempt(s).`,
          );
          return;
        }

        // 4. Hunters review (sequential, one agent at a time)
        this.setStatus(runId, 'reviewing');
        const roundFindings: Finding[] = [];
        const hunterOrder: readonly HunterKind[] = ['logic', 'security', 'edge'];

        for (const hunter of hunterOrder) {
          const agent = HUNTER_AGENTS[hunter];
          const hunterResult = await this.runAgent(
            runId,
            agent,
            run.workDir,
            `Review the implementation for this task:\n${task.spec}`,
          );
          const candidates = parseHunterFindings(hunterResult.content);
          for (const candidate of candidates) {
            const reproResult = await this.testRunner.runTests({
              workspaceDir: run.workDir,
              extraTestFile: {
                relativePath: 'tests/repro.test.js',
                content: candidate.reproTest,
              },
              timeoutMs: this.config.testTimeoutMs,
            });
            const confirmed = !reproResult.passed;
            const finding: Finding = {
              hunter,
              description: candidate.description,
              confirmed,
            };
            roundFindings.push(finding);
            this.emit(runId, 'finding.reported', agent.role, {
              hunter,
              description: finding.description,
              confirmed,
            });
          }
        }

        allFindings = roundFindings;
        confirmedFindings = roundFindings.filter((f) => f.confirmed);
        this.store.updateRun(runId, { findings: allFindings });

        // Lead review
        const reviewResult = await this.runAgent(
          runId,
          LEAD_REVIEW_AGENT,
          run.workDir,
          [
            `Task spec:\n${task.spec}`,
            `Confirmed findings (${confirmedFindings.length}):`,
            confirmedFindings.length > 0
              ? confirmedFindings.map((f) => `- [${f.hunter}] ${f.description}`).join('\n')
              : 'None.',
          ].join('\n\n'),
        );
        parseLeadReviewSummary(reviewResult.content);

        if (confirmedFindings.length > 0 && bugFixRound < this.config.maxBugFixRounds) {
          bugFixRound += 1;
          continue;
        }
        break;
      }

      commitRunChanges(run.workDir, `feat(run): complete round ${run.round} for ${run.taskId}`);
      const diff = getRunDiff(run.workDir);
      this.store.updateRun(runId, {
        diff,
        findings: allFindings,
        testOutput: lastTestOutput,
      });
      this.setStatus(runId, 'awaiting_approval');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.failRun(runId, reason);
    }
  }

  approveRun(runId: string): RunRecord {
    const run = this.store.getRun(runId);
    if (!run) {
      throw new Error(`Run not found: ${runId}`);
    }
    if (run.mode !== 'live') {
      throw new Error('Cannot approve a replay run');
    }
    if (run.status !== 'awaiting_approval') {
      throw new Error(`Run ${runId} cannot be approved in status "${run.status}"`);
    }

    const mergedDiff = mergeRunBranch(run.workDir, run.branchName);
    const updated = this.store.updateRun(runId, {
      status: 'merged',
      diff: mergedDiff || run.diff,
    });
    this.emit(runId, 'status.changed', null, { status: 'merged' });
    return updated;
  }

  rejectRun(runId: string, comment: string): RunRecord {
    const run = this.store.getRun(runId);
    if (!run) {
      throw new Error(`Run not found: ${runId}`);
    }
    if (run.mode !== 'live') {
      throw new Error('Cannot reject a replay run');
    }
    if (run.status !== 'awaiting_approval') {
      throw new Error(`Run ${runId} cannot be rejected in status "${run.status}"`);
    }
    const task = findTask(this.config.demoTasksDir, run.taskId);
    if (!task) {
      throw new Error(`Task not found: ${run.taskId}`);
    }
    this.assertNoWorkingLiveRun();

    const updated = this.store.updateRun(runId, {
      status: 'planning',
      rejectionComment: comment,
      round: run.round + 1,
    });
    this.emit(runId, 'status.changed', null, { status: 'planning' });

    const promise = this.executePipeline(updated, task).finally(() => {
      this.activeRuns.delete(runId);
    });
    this.activeRuns.set(runId, promise);
    return updated;
  }

  resumeIncompleteRuns(): number {
    const incomplete = this.store.listIncompleteRuns();
    let resumed = 0;
    for (const run of incomplete) {
      if (this.activeRuns.has(run.id)) continue;
      if (!fs.existsSync(run.workDir)) {
        this.failRun(run.id, 'Run workspace missing on server restart.');
        continue;
      }
      const task = findTask(this.config.demoTasksDir, run.taskId);
      if (!task) {
        this.failRun(run.id, `Task ${run.taskId} no longer exists.`);
        continue;
      }
      const promise = this.executePipeline(run, task).finally(() => {
        this.activeRuns.delete(run.id);
      });
      this.activeRuns.set(run.id, promise);
      resumed += 1;
    }
    return resumed;
  }
}
