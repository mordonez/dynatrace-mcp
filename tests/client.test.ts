import { describe, it, expect, vi, beforeEach } from "vitest";
import { DynatraceClient } from "../src/client.js";
import { DynatraceApiError, ScopeError } from "../src/errors.js";

const baseConfig = {
  DYNATRACE_BASE_URL: "https://test.live.dynatrace.com",
  DYNATRACE_ACCESS_TOKEN: "test-token",
  DT_MAX_RESULTS: 200,
  DT_REQUEST_TIMEOUT_MS: 5000,
  DT_MAX_RETRIES: 2,
};

describe("DynatraceClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("sends Api-Token Authorization header on every request", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchSpy);

    const client = new DynatraceClient(baseConfig);
    await client.get("/api/v2/entities");

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(options.headers).toMatchObject({
      Authorization: "Api-Token test-token",
    });
  });

  it("throws DynatraceApiError on 400", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "Bad entitySelector" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        })
      )
    );

    const client = new DynatraceClient(baseConfig);
    await expect(client.get("/api/v2/entities")).rejects.toThrow(DynatraceApiError);
  });

  it("throws ScopeError on 403", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ message: "Token does not have entities.read scope" }),
          { status: 403, headers: { "content-type": "application/json" } }
        )
      )
    );

    const client = new DynatraceClient(baseConfig);
    await expect(client.get("/api/v2/entities")).rejects.toThrow(ScopeError);
  });

  it("retries on 429 and succeeds on second attempt", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ result: "ok" }), { status: 200 })
      );
    vi.stubGlobal("fetch", fetchSpy);

    const client = new DynatraceClient({ ...baseConfig, DT_MAX_RETRIES: 2 });
    const result = await client.get<{ result: string }>("/api/v2/test");

    expect(result.result).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("throws after exhausting retries on 500", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "Internal Server Error" }), {
          status: 500,
        })
      )
    );

    const client = new DynatraceClient({ ...baseConfig, DT_MAX_RETRIES: 1 });
    await expect(client.get("/api/v2/test")).rejects.toThrow(DynatraceApiError);
  });

  it("paginates with nextPageKey — second request sends ONLY nextPageKey", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            totalCount: 4,
            pageSize: 2,
            nextPageKey: "cursor-abc",
            items: [{ id: 1 }, { id: 2 }],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            totalCount: 4,
            pageSize: 2,
            items: [{ id: 3 }, { id: 4 }],
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchSpy);

    const client = new DynatraceClient(baseConfig);
    const result = await client.paginate("/api/v2/items", { from: "now-1h" }, "items", 200);

    expect(result.items).toHaveLength(4);
    expect(result.totalCount).toBe(4);
    expect(result.hasMore).toBe(false);

    const secondCallUrl = new URL(fetchSpy.mock.calls[1][0] as string);
    expect(secondCallUrl.searchParams.get("nextPageKey")).toBe("cursor-abc");
    expect(secondCallUrl.searchParams.has("from")).toBe(false);
    expect(secondCallUrl.searchParams.has("pageSize")).toBe(false);
  });

  it("post sends correct method and body", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchSpy);

    const client = new DynatraceClient(baseConfig);
    await client.post("/api/v2/something", { key: "value" });

    const [, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(options.method).toBe("POST");
    expect(options.body).toBe(JSON.stringify({ key: "value" }));
  });

  it("stops paginating when maxResults reached", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            totalCount: 100,
            nextPageKey: "cursor-next",
            items: [{ id: 1 }, { id: 2 }],
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchSpy);

    const client = new DynatraceClient(baseConfig);
    const result = await client.paginate("/api/v2/items", {}, "items", 2);

    expect(result.items).toHaveLength(2);
    expect(result.hasMore).toBe(true);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});
