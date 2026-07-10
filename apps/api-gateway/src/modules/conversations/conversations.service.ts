import { MembershipRole, type Conversation, type Message, type MessageRole, type PrismaClient } from "@rudra/db";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { ConversationsRepository } from "./conversations.repository.js";
import type { CreateConversationRequest } from "./conversations.schema.js";

export interface ConversationDto {
  id: string;
  projectId: string;
  userId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  tokens: number | null;
  agentId: string | null;
  createdAt: string;
}

function toConversationDto(c: Conversation): ConversationDto {
  return {
    id: c.id,
    projectId: c.projectId,
    userId: c.userId,
    title: c.title,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function toMessageDto(m: Message): MessageDto {
  return {
    id: m.id,
    conversationId: m.conversationId,
    role: m.role,
    content: m.content,
    tokens: m.tokens,
    agentId: m.agentId,
    createdAt: m.createdAt.toISOString(),
  };
}

export class ConversationsService {
  constructor(
    private readonly repo: ConversationsRepository,
    private readonly prisma: PrismaClient,
    private readonly log: Logger,
  ) {}

  async listConversations(userId: string, projectId: string): Promise<ConversationDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const rows = await this.repo.listByProject(projectId);
    return rows.map(toConversationDto);
  }

  async createConversation(
    userId: string,
    projectId: string,
    input: CreateConversationRequest,
  ): Promise<ConversationDto> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const conversation = await this.repo.create({ projectId, userId, title: input.title });
    this.log.info("conversation created", { conversationId: conversation.id, projectId });
    return toConversationDto(conversation);
  }

  async listMessages(userId: string, conversationId: string): Promise<MessageDto[]> {
    const conversation = await this.repo.findById(conversationId);
    if (!conversation) throw new AppError(ErrorCode.NOT_FOUND, "Conversation not found.");
    await this.assertProjectRole(userId, conversation.projectId, MembershipRole.MEMBER);
    const messages = await this.repo.listMessages(conversationId);
    return messages.map(toMessageDto);
  }

  /** Resolve a live project's org and enforce the caller's role in it. */
  private async assertProjectRole(
    userId: string,
    projectId: string,
    minRole: MembershipRole,
  ): Promise<string> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, minRole);
    return orgId;
  }
}
