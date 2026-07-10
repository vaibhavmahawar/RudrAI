import { type Prisma, type PrismaClient, type ToolCallStatus } from "@rudra/db";

export interface StepRef {
  runId: string;
  projectId: string;
}

export interface CreateToolCallData {
  runStepId: string;
  toolName: string;
  input: Record<string, unknown>;
  permissionGranted: boolean;
}

export interface UpdateToolCallData {
  status: ToolCallStatus;
  output?: unknown;
  latencyMs?: number;
  error?: string | null;
  finishedAt?: Date;
}

/** Persists the durable `tool_calls` record and resolves a step's run/project for correlation. */
export class ToolCallsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async resolveStep(runStepId: string): Promise<StepRef | null> {
    const step = await this.prisma.runStep.findUnique({
      where: { id: runStepId },
      select: { runId: true, run: { select: { projectId: true } } },
    });
    return step ? { runId: step.runId, projectId: step.run.projectId } : null;
  }

  async create(data: CreateToolCallData): Promise<string> {
    const row = await this.prisma.toolCall.create({
      data: {
        runStepId: data.runStepId,
        toolName: data.toolName,
        input: data.input as Prisma.InputJsonValue,
        permissionGranted: data.permissionGranted,
        status: "RUNNING",
        startedAt: new Date(),
      },
      select: { id: true },
    });
    return row.id;
  }

  async update(id: string, data: UpdateToolCallData): Promise<void> {
    await this.prisma.toolCall.update({
      where: { id },
      data: {
        status: data.status,
        output: (data.output ?? undefined) as Prisma.InputJsonValue | undefined,
        latencyMs: data.latencyMs,
        error: data.error ?? null,
        finishedAt: data.finishedAt ?? new Date(),
      },
    });
  }
}
