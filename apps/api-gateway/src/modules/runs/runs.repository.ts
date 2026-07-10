import {
  type Approval,
  type ApprovalStatus,
  type MessageRole,
  type Prisma,
  type PrismaClient,
  type RoleType,
  type Run,
  type RunStatus,
  type RunStep,
  type StepStatus,
} from "@rudra/db";

export type ApprovalWithRun = Approval & { run: Run };

export interface CreateStepData {
  runId: string;
  roleType: RoleType;
  sequence: number;
  title: string;
  status: StepStatus;
  input?: Record<string, unknown>;
  startedAt?: Date;
}

export interface UpdateStepData {
  status?: StepStatus;
  output?: Record<string, unknown>;
  reasoningSummary?: string | null;
  latencyMs?: number;
  finishedAt?: Date;
}

/** Data access for runs, steps, and the messages a run appends. */
export class RunsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Owning org of a live project — the anchor for authorization. */
  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  findById(runId: string): Promise<Run | null> {
    return this.prisma.run.findUnique({ where: { id: runId } });
  }

  listByProject(projectId: string): Promise<Run[]> {
    return this.prisma.run.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    });
  }

  createRun(data: {
    projectId: string;
    conversationId?: string | null;
    requirement: string;
    createdById: string;
    stack?: string | null;
  }): Promise<Run> {
    return this.prisma.run.create({
      data: {
        projectId: data.projectId,
        conversationId: data.conversationId ?? null,
        requirement: data.requirement,
        createdById: data.createdById,
        stack: data.stack ?? null,
      },
    });
  }

  setStatus(
    runId: string,
    status: RunStatus,
    times: { startedAt?: Date; finishedAt?: Date } = {},
  ): Promise<Run> {
    return this.prisma.run.update({
      where: { id: runId },
      data: { status, ...times },
    });
  }

  /** Persist the target stack chosen at the stack-approval gate before building begins. */
  setStack(runId: string, stack: string): Promise<Run> {
    return this.prisma.run.update({
      where: { id: runId },
      data: { stack },
    });
  }

  createStep(data: CreateStepData): Promise<RunStep> {
    return this.prisma.runStep.create({
      data: {
        runId: data.runId,
        roleType: data.roleType,
        sequence: data.sequence,
        title: data.title,
        status: data.status,
        input: (data.input ?? undefined) as Prisma.InputJsonValue | undefined,
        startedAt: data.startedAt ?? null,
      },
    });
  }

  updateStep(stepId: string, data: UpdateStepData): Promise<RunStep> {
    return this.prisma.runStep.update({
      where: { id: stepId },
      data: {
        status: data.status,
        output: (data.output ?? undefined) as Prisma.InputJsonValue | undefined,
        reasoningSummary: data.reasoningSummary ?? undefined,
        latencyMs: data.latencyMs,
        finishedAt: data.finishedAt,
      },
    });
  }

  listSteps(runId: string): Promise<RunStep[]> {
    return this.prisma.runStep.findMany({
      where: { runId },
      orderBy: { sequence: "asc" },
    });
  }

  findStep(runId: string, stepId: string): Promise<RunStep | null> {
    return this.prisma.runStep.findFirst({ where: { id: stepId, runId } });
  }

  appendMessage(data: {
    conversationId: string;
    role: MessageRole;
    content: string;
    tokens?: number | null;
  }): Promise<void> {
    return this.prisma.message
      .create({
        data: {
          conversationId: data.conversationId,
          role: data.role,
          content: data.content,
          tokens: data.tokens ?? null,
        },
      })
      .then(() => undefined);
  }

  createApproval(data: {
    runId: string;
    kind: string;
    payload: Record<string, unknown>;
  }): Promise<Approval> {
    return this.prisma.approval.create({
      data: {
        runId: data.runId,
        kind: data.kind,
        payload: data.payload as Prisma.InputJsonValue,
      },
    });
  }

  findApprovalById(id: string): Promise<ApprovalWithRun | null> {
    return this.prisma.approval.findUnique({ where: { id }, include: { run: true } });
  }

  /** Project's approvals (newest first), optionally filtered by status, with the run for context. */
  listApprovalsByProject(projectId: string, status?: ApprovalStatus): Promise<ApprovalWithRun[]> {
    return this.prisma.approval.findMany({
      where: { run: { projectId }, ...(status ? { status } : {}) },
      include: { run: true },
      orderBy: { requestedAt: "desc" },
    });
  }

  decideApproval(
    id: string,
    data: { status: ApprovalStatus; decidedById: string; reason?: string | null },
  ): Promise<Approval> {
    return this.prisma.approval.update({
      where: { id },
      data: {
        status: data.status,
        decidedById: data.decidedById,
        reason: data.reason ?? null,
        decidedAt: new Date(),
      },
    });
  }

  /** True if the conversation exists, is live, and belongs to the given project. */
  async conversationInProject(conversationId: string, projectId: string): Promise<boolean> {
    const found = await this.prisma.conversation.findFirst({
      where: { id: conversationId, projectId, deletedAt: null },
      select: { id: true },
    });
    return found !== null;
  }
}
