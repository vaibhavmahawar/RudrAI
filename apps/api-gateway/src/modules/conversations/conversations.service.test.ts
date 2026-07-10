import { describe, expect, it } from "vitest";
import { MessageRole, type Conversation, type Message, type PrismaClient } from "@rudra/db";
import { createLogger, ErrorCode } from "@rudra/shared";
import { ConversationsService } from "./conversations.service.js";
import type { ConversationsRepository } from "./conversations.repository.js";

const log = createLogger("test", "error");

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: "cnv1",
    projectId: "prj1",
    userId: "user1",
    title: "Chat",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    deletedAt: null,
    ...overrides,
  } as Conversation;
}

function fakeRepo(store: { conversations: Conversation[]; messages: Message[] }): ConversationsRepository {
  const repo: Partial<ConversationsRepository> = {
    async findProjectOrgId(projectId) {
      return projectId === "prj1" ? "org1" : null;
    },
    async listByProject(projectId) {
      return store.conversations.filter((c) => c.projectId === projectId);
    },
    async create(data) {
      const c = makeConversation({ id: `cnv${store.conversations.length + 1}`, ...data });
      store.conversations.push(c);
      return c;
    },
    async findById(id) {
      return store.conversations.find((c) => c.id === id) ?? null;
    },
    async listMessages(conversationId) {
      return store.messages.filter((m) => m.conversationId === conversationId);
    },
  };
  return repo as ConversationsRepository;
}

function fakePrisma(role: string | null): PrismaClient {
  return {
    membership: { findUnique: async () => (role ? { role } : null) },
  } as unknown as PrismaClient;
}

describe("ConversationsService", () => {
  it("creates and lists conversations for a member", async () => {
    const store = { conversations: [] as Conversation[], messages: [] as Message[] };
    const service = new ConversationsService(fakeRepo(store), fakePrisma("MEMBER"), log);

    const created = await service.createConversation("user1", "prj1", { title: "Kickoff" });
    expect(created.title).toBe("Kickoff");

    const list = await service.listConversations("user1", "prj1");
    expect(list).toHaveLength(1);
  });

  it("lists messages of a conversation", async () => {
    const store = {
      conversations: [makeConversation()],
      messages: [
        { id: "m1", conversationId: "cnv1", role: MessageRole.USER, content: "hi", tokens: null, agentId: null, createdAt: new Date() } as Message,
      ],
    };
    const service = new ConversationsService(fakeRepo(store), fakePrisma("MEMBER"), log);

    const msgs = await service.listMessages("user1", "cnv1");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.role).toBe(MessageRole.USER);
  });

  it("404s for an unknown conversation", async () => {
    const store = { conversations: [] as Conversation[], messages: [] as Message[] };
    const service = new ConversationsService(fakeRepo(store), fakePrisma("MEMBER"), log);

    await expect(service.listMessages("user1", "missing")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("blocks a non-member (cross-tenant)", async () => {
    const store = { conversations: [] as Conversation[], messages: [] as Message[] };
    const service = new ConversationsService(fakeRepo(store), fakePrisma(null), log);

    await expect(service.listConversations("intruder", "prj1")).rejects.toMatchObject({
      code: ErrorCode.CROSS_TENANT,
    });
  });
});
