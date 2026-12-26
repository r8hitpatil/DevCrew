import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { createTask, createTaskBodySchema, TaskExistsError } from '../core/create-task.js';
import type { Orchestrator } from '../core/orchestrator.js';
import { loadTasks } from '../core/tasks.js';
import type { SqliteStore } from '../store/sqlite.js';
import { toRunResponse, type RunEvent } from '../types.js';

const startRunBodySchema = z
  .object({
    taskId: z.string().min(1),
    mode: z.enum(['live', 'replay']),
    sourceRunId: z.string().min(1).optional(),
  })
  .refine((data) => !(data.mode === 'live' && data.sourceRunId !== undefined), {
    message: 'sourceRunId is only allowed in replay mode',
  });

const rejectRunBodySchema = z.object({
  comment: z.string().min(1),
});

function formatSseEvent(event: RunEvent): string {
  return `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;
}

export interface BuildServerOptions {
  readonly config: AppConfig;
  readonly store: SqliteStore;
  readonly orchestrator: Orchestrator;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: options.config.corsOrigin,
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/tasks', async () => {
    const tasks = loadTasks(options.config.demoTasksDir);
    return tasks.map(({ id, title, spec }) => ({ id, title, spec }));
  });

  app.post('/tasks', async (request, reply) => {
    const parsed = createTaskBodySchema.safeParse(request.body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid request body';
      return reply.code(400).send({ error: message, details: parsed.error.flatten() });
    }

    try {
      return reply.code(201).send(createTask(options.config.demoTasksDir, parsed.data));
    } catch (error) {
      if (error instanceof TaskExistsError) {
        return reply.code(409).send({ error: error.message });
      }
      const message = error instanceof Error ? error.message : String(error);
      return reply.code(500).send({ error: `Could not create the task: ${message}` });
    }
  });

  app.get('/runs', async () => {
    return options.store.listRunSummaries(50);
  });

  app.post('/runs', async (request, reply) => {
    const parsed = startRunBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid request body', details: parsed.error.flatten() });
    }

    try {
      const record = options.orchestrator.startRun(
        parsed.data.taskId,
        parsed.data.mode,
        parsed.data.sourceRunId,
      );
      return reply.code(201).send({ runId: record.id });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = message.includes('not found') ? 404 : 409;
      return reply.code(code).send({ error: message });
    }
  });

  app.get<{ Params: { id: string } }>('/runs/:id', async (request, reply) => {
    const run = options.store.getRun(request.params.id);
    if (!run) {
      return reply.code(404).send({ error: `Run not found: ${request.params.id}` });
    }
    return toRunResponse(run);
  });

  app.get<{ Params: { id: string } }>('/runs/:id/events', async (request, reply) => {
    const runId = request.params.id;
    const run = options.store.getRun(runId);
    if (!run) {
      return reply.code(404).send({ error: `Run not found: ${runId}` });
    }

    const lastEventIdHeader = request.headers['last-event-id'];
    const rawLastId = Array.isArray(lastEventIdHeader) ? lastEventIdHeader[0] : lastEventIdHeader;
    const parsedLastId = rawLastId ? Number.parseInt(rawLastId, 10) : 0;
    let lastSentSeq = Number.isFinite(parsedLastId) && parsedLastId > 0 ? parsedLastId : 0;

    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'access-control-allow-origin': options.config.corsOrigin,
    });
    reply.raw.flushHeaders();

    const writeEvent = (event: RunEvent): void => {
      if (event.seq <= lastSentSeq) return;
      lastSentSeq = event.seq;
      if (!reply.raw.destroyed && !reply.raw.writableEnded) {
        reply.raw.write(formatSseEvent(event));
      }
    };

    const unsubscribe = options.orchestrator.subscribe(runId, writeEvent);

    // Replay persisted events in seq order after subscribing so nothing is missed.
    const existingEvents = options.store.getEvents(runId, lastSentSeq);
    for (const event of existingEvents) {
      writeEvent(event);
    }

    request.raw.on('close', () => {
      unsubscribe();
    });
  });

  app.post<{ Params: { id: string } }>('/runs/:id/approve', async (request, reply) => {
    try {
      const updated = options.orchestrator.approveRun(request.params.id);
      return reply.send({ status: updated.status });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = message.includes('not found') ? 404 : 409;
      return reply.code(code).send({ error: message });
    }
  });

  app.post<{ Params: { id: string } }>('/runs/:id/reject', async (request, reply) => {
    const parsed = rejectRunBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid request body', details: parsed.error.flatten() });
    }

    try {
      const updated = options.orchestrator.rejectRun(request.params.id, parsed.data.comment);
      return reply.send({ status: updated.status });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const code = message.includes('not found') ? 404 : 409;
      return reply.code(code).send({ error: message });
    }
  });

  return app;
}
