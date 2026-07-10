import { type Conversation, type Message, type PrismaClient } from "@rudra/db";

/** Data access only. Reads exclude soft-deleted conversations (Level 5 §10). */
export class ConversationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Owning org of a live project — the anchor for authorization. */
  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  listByProject(projectId: string): Promise<Conversation[]> {
    return this.prisma.conversation.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
  }

  create(data: { projectId: string; userId: string; title?: string | null }): Promise<Conversation> {
    return this.prisma.conversation.create({
      data: { projectId: data.projectId, userId: data.userId, title: data.title ?? null },
    });
  }

  findById(conversationId: string): Promise<Conversation | null> {
    return this.prisma.conversation.findFirst({
      where: { id: conversationId, deletedAt: null },
    });
  }

  listMessages(conversationId: string): Promise<Message[]> {
    return this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "asc" },
    });
  }
}
