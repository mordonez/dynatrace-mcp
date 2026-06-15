/**
 * MCP integration smoke test.
 *
 * Required environment:
 * - DYNATRACE_BASE_URL
 * - DYNATRACE_ACCESS_TOKEN
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const baseUrl = process.env.DYNATRACE_BASE_URL ?? "";
const accessToken = process.env.DYNATRACE_ACCESS_TOKEN ?? "";

if (!baseUrl || !accessToken) {
  console.error("DYNATRACE_BASE_URL and DYNATRACE_ACCESS_TOKEN must be set");
  process.exit(1);
}

const transport = new StdioClientTransport({
  command: "node",
  args: ["dist/index.js"],
  env: {
    ...process.env,
    DYNATRACE_BASE_URL: baseUrl,
    DYNATRACE_ACCESS_TOKEN: accessToken,
  },
});

const client = new Client({ name: "dynatrace-mcp-test", version: "1.0.0" });
await client.connect(transport);

type Result = { tool: string; status: "OK" | "FAIL" | "SKIP"; detail: string };
const results: Result[] = [];

async function call(
  tool: string,
  args: Record<string, unknown>,
  expectKey?: string
): Promise<Record<string, unknown> | undefined> {
  try {
    const res = await client.callTool({ name: tool, arguments: args });
    const raw = (res.content as Array<{ text: string }>)[0]?.text ?? "";
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    if (parsed.error) {
      results.push({
        tool,
        status: "FAIL",
        detail: `${parsed.error}: ${parsed.message ?? ""}`,
      });
      return parsed;
    }

    const detail = expectKey
      ? `${expectKey}=${JSON.stringify(parsed[expectKey]).slice(0, 100)}`
      : JSON.stringify(parsed).slice(0, 120);
    results.push({ tool, status: "OK", detail });
    return parsed;
  } catch (err) {
    results.push({ tool, status: "FAIL", detail: (err as Error).message });
    return undefined;
  }
}

const { tools } = await client.listTools();
console.log(`Registered tools (${tools.length}): ${tools.map((tool) => tool.name).join(", ")}`);

await call("dt_discover_entities", { from: "now-3h", to: "now", max_results: 5 }, "totalCount");

const entities = await call(
  "dt_list_entities",
  { entity_type: "SERVICE", from: "now-3h", to: "now", max_results: 5 },
  "totalCount"
);

const firstEntity = (entities?.items as Array<{ entityId?: string }> | undefined)?.[0];
if (firstEntity?.entityId) {
  await call("dt_get_entity", { entity_id: firstEntity.entityId }, "item");
} else {
  results.push({ tool: "dt_get_entity", status: "SKIP", detail: "No SERVICE entity found" });
}

await call(
  "dt_list_problems",
  { status: "OPEN", from: "now-2h", to: "now", max_results: 5 },
  "totalCount"
);

const closedProblems = await call(
  "dt_list_problems",
  { status: "CLOSED", from: "now-30d", to: "now", max_results: 5 },
  "totalCount"
);

const firstProblem = (closedProblems?.items as Array<{ problemId?: string }> | undefined)?.[0];
if (firstProblem?.problemId) {
  await call("dt_get_problem", { problem_id: firstProblem.problemId }, "item");
} else {
  results.push({ tool: "dt_get_problem", status: "SKIP", detail: "No closed problem found" });
}

await call("dt_analyze_problems", { days: 30 }, "totalProblems");
await call("dt_list_events", { from: "now-24h", to: "now", max_results: 5 }, "totalCount");
await call(
  "dt_list_events",
  { event_type: "CUSTOM_DEPLOYMENT", from: "now-30d", to: "now", max_results: 5 },
  "totalCount"
);
await call("dt_list_metrics", { text: "cpu", max_results: 5 }, "totalCount");
await call(
  "dt_query_metrics",
  {
    metric_selector: "builtin:host.cpu.usage",
    resolution: "5m",
    from: "now-1h",
    to: "now",
    max_output_items: 5,
  },
  "totalCount"
);
await call("dt_list_slos", { time_frame: "CURRENT", max_results: 5 }, "totalCount");

await client.close();

const passed = results.filter((result) => result.status === "OK").length;
const failed = results.filter((result) => result.status === "FAIL").length;
const skipped = results.filter((result) => result.status === "SKIP").length;

for (const result of results) {
  console.log(`${result.status.padEnd(4)} ${result.tool}: ${result.detail}`);
}
console.log(`Results: ${passed} OK, ${failed} FAIL, ${skipped} SKIP`);

if (failed > 0) process.exit(1);
