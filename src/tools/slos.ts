import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import { formatResult, formatError, j } from "./shared.js";

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_list_slos",
    "List Dynatrace SLOs (Service Level Objectives) with their current status, error budget remaining, and burn rate. Useful for checking compliance of Liferay services.",
    {
      slo_selector: z
        .string()
        .optional()
        .describe("Filter SLOs by name (partial match supported)"),
      time_frame: z
        .enum(["CURRENT", "GTF"])
        .optional()
        .default("CURRENT")
        .describe("CURRENT = active window, GTF = custom time range (requires from/to)"),
      from: z.string().optional().describe("Start for GTF time frame (e.g. now-30d)"),
      to: z.string().optional().describe("End for GTF time frame"),
      evaluate: z
        .boolean()
        .optional()
        .default(true)
        .describe("Force SLO recalculation (default: true)"),
      sort: z
        .enum(["name", "-name"])
        .optional()
        .default("name")
        .describe("Sort order (default: name ascending)"),
      max_results: z.coerce.number().int().positive().max(500).optional().default(50),
      max_output_items: z.coerce
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .default(50)
        .describe("Maximum SLOs returned in the MCP response"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw Dynatrace SLOs instead of compact summaries"),
    },
    async ({
      slo_selector,
      time_frame,
      from,
      to,
      evaluate,
      sort,
      max_results,
      max_output_items,
      include_raw,
    }) => {
      try {
        const result = await client.paginate(
          "/api/v2/slo",
          {
            sloSelector: slo_selector,
            timeFrame: time_frame,
            from,
            to,
            evaluate: evaluate ? "true" : "false",
            sort,
          },
          "slo",
          max_results,
          evaluate ? 25 : 50  // DT API limits to 25 SLOs per page when evaluate=true
        );

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(result, {
                  endpoint: "/api/v2/slo",
                  timeFrame: time_frame,
                  from,
                  to,
                },
                {
                  includeRaw: include_raw,
                  maxItems: max_output_items,
                  maxArrayItems: 5,
                  maxDepth: 3,
                }
                )
              ),
            },
          ],
        };
      } catch (error) {
        return { content: [{ type: "text" as const, text: formatError(error) }] };
      }
    }
  );
}
