import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type {
  AgentRole,
  EventDataMap,
  Finding,
  RunEvent,
  RunEventType,
  RunMode,
  RunRecord,
  RunStatus,
  RunSummary,
} from '../types.js';

interface RunRow {
  readonly id: string;
  readonly task_id: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
  readonly plan_json: string;
  readonly diff: string;
  readonly test_output: string;
  readonly findings_json: string;
  readonly branch_name: string;
  readonly work_dir: string;
  readonly source_run_id: string | null;
  readonly rejection_comment: string | null;
  readonly round: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface EventRow {
  readonly run_id: string;
  readonly seq: number;
  readonly time: string;
  readonly type: RunEventType;
  readonly agent: AgentRole | null;
  readonly data_json: string;
}

export interface CreateRunInput {
  readonly id: string;
  readonly taskId: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
  readonly branchName: string;
  readonly workDir: string;
  readonly sourceRunId?: string | null;
}

export interface UpdateRunPatch {
  readonly status?: RunStatus;
  readonly plan?: readonly string[];
  readonly diff?: string;
  readonly testOutput?: string;
  readonly findings?: readonly Finding[];
  readonly rejectionComment?: string | null;
  readonly round?: number;
}

interface RunSummaryRow {
  readonly id: string;
  readonly task_id: string;
  readonly mode: RunMode;
  readonly status: RunStatus;
  readonly round: number;
  readonly failed_test_runs: number;
  readonly created_at: string;
}

function mapRunSummaryRow(row: RunSummaryRow): RunSummary {
  return {
    id: row.id,
    taskId: row.task_id,
    mode: row.mode,
    status: row.status,
    round: row.round,
    failedTestRuns: row.failed_test_runs,
    createdAt: row.created_at,
  };
}

function mapRunRow(row: RunRow): RunRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    mode: row.mode,
    status: row.status,
    plan: JSON.parse(row.plan_json) as string[],
    diff: row.diff,
    testOutput: row.test_output,
    findings: JSON.parse(row.findings_json) as Finding[],
    branchName: row.branch_name,
    workDir: row.work_dir,
    sourceRunId: row.source_run_id,
    rejectionComment: row.rejection_comment,
    round: row.round,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEventRow(row: EventRow): RunEvent {
  return {
    runId: row.run_id,
    seq: row.seq,
    time: row.time,
    type: row.type,
    agent: row.agent,
    data: JSON.parse(row.data_json) as EventDataMap[RunEventType],
  };
}

export class SqliteStore {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('live', 'replay')),
        status TEXT NOT NULL,
        plan_json TEXT NOT NULL DEFAULT '[]',
        diff TEXT NOT NULL DEFAULT '',
        test_output TEXT NOT NULL DEFAULT '',
        findings_json TEXT NOT NULL DEFAULT '[]',
        branch_name TEXT NOT NULL,
        work_dir TEXT NOT NULL,
        source_run_id TEXT,
        rejection_comment TEXT,
        round INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        run_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        time TEXT NOT NULL,
        type TEXT NOT NULL,
        agent TEXT,
        data_json TEXT NOT NULL,
        PRIMARY KEY (run_id, seq),
        FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_runs_task_mode_status
        ON runs(task_id, mode, status, updated_at DESC);
    `);
  }

  createRun(input: CreateRunInput): RunRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO runs (
          id, task_id, mode, status, branch_name, work_dir, source_run_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.taskId,
        input.mode,
        input.status,
        input.branchName,
        input.workDir,
        input.sourceRunId ?? null,
        now,
        now,
      );
    const created = this.getRun(input.id);
    if (!created) {
      throw new Error(`Failed to load newly created run ${input.id}`);
    }
    return created;
  }

  getRun(id: string): RunRecord | null {
    const row = this.db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as RunRow | undefined;
    return row ? mapRunRow(row) : null;
  }

  listRuns(): RunRecord[] {
    const rows = this.db.prepare('SELECT * FROM runs ORDER BY created_at DESC').all() as RunRow[];
    return rows.map(mapRunRow);
  }

  listRunSummaries(limit = 50): RunSummary[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.task_id, r.mode, r.status, r.round, r.created_at,
           (SELECT COUNT(*) FROM events e
            WHERE e.run_id = r.id
              AND e.type = 'tests.finished'
              AND json_extract(e.data_json, '$.passed') = 0) AS failed_test_runs
         FROM runs r
         ORDER BY r.created_at DESC
         LIMIT ?`,
      )
      .all(limit) as RunSummaryRow[];
    return rows.map(mapRunSummaryRow);
  }

  listIncompleteRuns(): RunRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM runs
         WHERE mode = 'live'
           AND status IN ('queued', 'planning', 'testing', 'coding', 'verifying', 'reviewing')
         ORDER BY created_at ASC`,
      )
      .all() as RunRow[];
    return rows.map(mapRunRow);
  }

  findLatestSavedLiveRun(taskId: string): RunRecord | null {
    const row = this.db
      .prepare(
        `SELECT * FROM runs
         WHERE task_id = ?
           AND mode = 'live'
           AND status IN ('awaiting_approval', 'merged')
         ORDER BY updated_at DESC
         LIMIT 1`,
      )
      .get(taskId) as RunRow | undefined;
    return row ? mapRunRow(row) : null;
  }

  updateRun(id: string, patch: UpdateRunPatch): RunRecord {
    const existing = this.getRun(id);
    if (!existing) {
      throw new Error(`Run not found: ${id}`);
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE runs
         SET status = ?,
             plan_json = ?,
             diff = ?,
             test_output = ?,
             findings_json = ?,
             rejection_comment = ?,
             round = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.status ?? existing.status,
        JSON.stringify(patch.plan ?? existing.plan),
        patch.diff ?? existing.diff,
        patch.testOutput ?? existing.testOutput,
        JSON.stringify(patch.findings ?? existing.findings),
        patch.rejectionComment !== undefined ? patch.rejectionComment : existing.rejectionComment,
        patch.round ?? existing.round,
        now,
        id,
      );
    const updated = this.getRun(id);
    if (!updated) {
      throw new Error(`Failed to reload run ${id}`);
    }
    return updated;
  }

  appendEvent<T extends RunEventType>(
    runId: string,
    type: T,
    agent: AgentRole | null,
    data: EventDataMap[T],
  ): RunEvent<T> {
    const insertTx = this.db.transaction((): RunEvent<T> => {
      const row = this.db
        .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM events WHERE run_id = ?')
        .get(runId) as { readonly max_seq: number };
      const seq = row.max_seq + 1;
      const time = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO events (run_id, seq, time, type, agent, data_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(runId, seq, time, type, agent, JSON.stringify(data));
      return { runId, seq, time, type, agent, data };
    });

    return insertTx();
  }

  getEvents(runId: string, afterSeq = 0): RunEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM events WHERE run_id = ? AND seq > ? ORDER BY seq ASC')
      .all(runId, afterSeq) as EventRow[];
    return rows.map(mapEventRow);
  }

  close(): void {
    this.db.close();
  }
}
