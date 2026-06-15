import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { DynatraceClient } from "./client.js";
import { register as registerDiscovery } from "./tools/discovery.js";
import { register as registerProblems } from "./tools/problems.js";
import { register as registerEntities } from "./tools/entities.js";
import { register as registerMetrics } from "./tools/metrics.js";
import { register as registerEvents } from "./tools/events.js";
import { register as registerSlos } from "./tools/slos.js";
import { register as registerAnalysis } from "./tools/analysis.js";

async function main() {
  const config = loadConfig();
  const client = new DynatraceClient(config);

  const server = new McpServer({
    name: "dynatrace-mcp",
    version: "1.0.0",
  });

  registerDiscovery(server, client);
  registerProblems(server, client);
  registerEntities(server, client);
  registerMetrics(server, client);
  registerEvents(server, client);
  registerSlos(server, client);
  registerAnalysis(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.stderr.write("[dynatrace-mcp] Server ready — 10 tools registered\n");
}

main().catch((err) => {
  process.stderr.write(`[dynatrace-mcp] Fatal: ${(err as Error).message}\n`);
  process.exit(1);
});
