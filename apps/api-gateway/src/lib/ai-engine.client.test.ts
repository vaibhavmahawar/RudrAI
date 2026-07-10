import { describe, expect, it, vi } from "vitest";
import { HttpAiEngineClient } from "./ai-engine.client.js";

describe("HttpAiEngineClient", () => {
  it("sends the internal token and parses the models response", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)["x-internal-token"]).toBe("secret");
      return new Response(JSON.stringify({ providers: ["mock"], default: "mock" }), {
        status: 200,
      });
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000/",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    const info = await client.models();
    expect(info).toEqual({ providers: ["mock"], default: "mock" });
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://ai:8000/internal/models",
      expect.objectContaining({ headers: { "x-internal-token": "secret" } }),
    );
  });

  it("returns null on a non-2xx response", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 401 }));
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.models()).toBeNull();
  });

  it("returns null when the service is unreachable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.models()).toBeNull();
  });

  it("renderPrompt returns rendered text on 200 and sends the token", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)["x-internal-token"]).toBe("secret");
      expect(init?.method).toBe("POST");
      return new Response(JSON.stringify({ rendered: "Hello Ada" }), { status: 200 });
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    const res = await client.renderPrompt({ content: "Hello {{name}}", variables: { name: "Ada" } });
    expect(res).toEqual({ ok: true, rendered: "Hello Ada" });
  });

  it("renderPrompt maps 422 to invalid with the missing names", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ detail: { missing: ["name"] } }), { status: 422 }),
    );
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.renderPrompt({ content: "{{name}}", variables: {} })).toEqual({
      ok: false,
      kind: "invalid",
      missing: ["name"],
    });
  });

  it("renderPrompt maps unreachable to upstream", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.renderPrompt({ content: "{{name}}", variables: {} })).toEqual({
      ok: false,
      kind: "upstream",
    });
  });

  it("complete posts model+messages and maps snake_case usage to camelCase", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("http://ai:8000/internal/models/complete");
      expect((init?.headers as Record<string, string>)["x-internal-token"]).toBe("secret");
      const body = JSON.parse(init?.body as string) as { model: string; max_tokens: number };
      expect(body.model).toBe("mock");
      expect(body.max_tokens).toBe(512);
      return new Response(
        JSON.stringify({
          model: "mock",
          provider: "mock",
          content: "[mock] hi",
          finish_reason: "stop",
          usage: { prompt_tokens: 2, completion_tokens: 3 },
        }),
        { status: 200 },
      );
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    const res = await client.complete({ model: "mock", messages: [{ role: "user", content: "hi" }] });
    expect(res).toEqual({
      model: "mock",
      provider: "mock",
      content: "[mock] hi",
      finishReason: "stop",
      usage: { promptTokens: 2, completionTokens: 3 },
    });
  });

  it("complete returns null when ai-engine errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 500 }));
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(
      await client.complete({ model: "mock", messages: [{ role: "user", content: "hi" }] }),
    ).toBeNull();
  });

  it("embed posts to /internal/embeddings and returns vectors", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("http://ai:8000/internal/embeddings");
      expect((init?.headers as Record<string, string>)["x-internal-token"]).toBe("secret");
      const body = JSON.parse(init?.body as string) as { model: string; texts: string[] };
      expect(body.model).toBe("mock");
      expect(body.texts).toEqual(["hi"]);
      return new Response(
        JSON.stringify({ model: "mock", provider: "mock", dim: 3, vectors: [[0.1, 0.2, 0.3]] }),
        { status: 200 },
      );
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    const res = await client.embed({ model: "mock", texts: ["hi"] });
    expect(res).toEqual({ model: "mock", provider: "mock", dim: 3, vectors: [[0.1, 0.2, 0.3]] });
  });

  it("embed returns null when ai-engine errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 502 }));
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.embed({ model: "mock", texts: ["hi"] })).toBeNull();
  });

  it("syncGraph posts to the graph seam and maps snake_case → camelCase", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("http://ai:8000/internal/graph/sync");
      expect(init?.method).toBe("POST");
      expect((init?.headers as Record<string, string>)["x-internal-token"]).toBe("secret");
      return new Response(
        JSON.stringify({
          files_scanned: 4,
          files_changed: 2,
          files_deleted: 1,
          functions_upserted: 9,
        }),
        { status: 200 },
      );
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    const res = await client.syncGraph({ projectId: "p", repositoryId: "r" });
    expect(res).toEqual({
      filesScanned: 4,
      filesChanged: 2,
      filesDeleted: 1,
      functionsUpserted: 9,
    });
  });

  it("syncGraph returns null when ai-engine errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 500 }));
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.syncGraph({ projectId: "p", repositoryId: "r" })).toBeNull();
  });

  it("graphOverview GETs the seam with the token and returns parsed JSON", async () => {
    const overview = { files: 1, functions: 2, calls: 3, topFunctions: [] };
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("http://ai:8000/internal/graph/overview?projectId=p1");
      expect((init?.headers as Record<string, string>)["x-internal-token"]).toBe("secret");
      return new Response(JSON.stringify(overview), { status: 200 });
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.graphOverview("p1")).toEqual(overview);
  });

  it("graphCallers encodes the signatureId in the path", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(
        "http://ai:8000/internal/graph/functions/sig%2F1/callers?projectId=p1",
      );
      return new Response(JSON.stringify({ functions: [] }), { status: 200 });
    });
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.graphCallers("p1", "sig/1")).toEqual({ functions: [] });
  });

  it("graph reads return null when ai-engine errors", async () => {
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 502 }));
    const client = new HttpAiEngineClient(
      "http://ai:8000",
      "secret",
      3000,
      fetchImpl as unknown as typeof fetch,
    );
    expect(await client.graphImpact("p1", "sig1", 3)).toBeNull();
  });
});
