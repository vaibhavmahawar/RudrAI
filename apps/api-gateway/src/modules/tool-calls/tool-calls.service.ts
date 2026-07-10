import { MembershipRole, type PrismaClient, type ToolCall, type ToolCallStatus } from "@rudra/db";
import { AppError, ErrorCode } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { ToolCallsRepository } from "./tool-calls.repository.js";

export interface ToolCallDto {
  id: string;
  toolName: string;
  status: ToolCallStatus;
  permissionGranted: boolean;
  input: unknown;
  output: unknown;
  latencyMs: number | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

function toDto(tc: ToolCall): ToolCallDto {
  return {
    id: tc.id,
    toolName: tc.toolName,
    status: tc.status,
    permissionGranted: tc.permissionGranted,
    input: tc.input ?? null,
    output: tc.output ?? null,
    latencyMs: tc.latencyMs,
    error: tc.error,
    startedAt: tc.startedAt ? tc.startedAt.toISOString() : null,
    finishedAt: tc.finishedAt ? tc.finishedAt.toISOString() : null,
    createdAt: tc.createdAt.toISOString(),
  };
}

/** Read-only view of a step's tool-call trace (Level 6 §4). Membership-scoped like runs. */
export class ToolCallsService {
  constructor(
    private readonly repo: ToolCallsRepository,
    private readonly prisma: PrismaClient,
  ) {}

  async listForStep(userId: string, stepId: string): Promise<ToolCallDto[]> {
    const orgId = await this.repo.findStepOrgId(stepId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Step not found.");
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);
    const calls = await this.repo.listByStep(stepId);
    return calls.map(toDto);
  }
}
