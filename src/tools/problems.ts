import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import { compactProblem, formatResult, formatSingle, formatError, j } from "./shared.js";

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_list_problems",
    "List Dynatrace problems (incidents). Filter by status, severity, entity selector, and time window. Returns problem title, severity, affected entities, and Davis AI root cause summary.",
    {
      status: z
        .enum(["OPEN", "CLOSED"])
        .optional()
        .default("OPEN")
        .describe("Problem status (default: OPEN)"),
      entity_selector: z
        .string()
        .optional()
        .describe(
          'DT entity selector to scope to specific entities (e.g. type(PROCESS_GROUP),entityName.contains("liferay"))'
        ),
      problem_selector: z
        .string()
        .optional()
        .describe(
          'Problem selector for advanced filtering (e.g. severityLevel("AVAILABILITY"))'
        ),
      severity_level: z
        .enum([
          "AVAILABILITY",
          "ERROR",
          "SLOWDOWN",
          "PERFORMANCE",
          "RESOURCE_CONTENTION",
          "CUSTOM_ALERT",
        ])
        .optional()
        .describe("Filter by severity level"),
      from: z.string().optional().default("now-2h").describe("Time window start (default: now-2h)"),
      to: z.string().optional().default("now").describe("Time window end"),
      max_results: z.coerce.number().int().positive().max(500).optional().default(50),
      max_output_items: z.coerce
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .default(50)
        .describe("Maximum items returned in the MCP response (keeps LLM token usage bounded)"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw Dynatrace items instead of compact summaries"),
    },
    async ({
      status,
      entity_selector,
      problem_selector,
      severity_level,
      from,
      to,
      max_results,
      max_output_items,
      include_raw,
    }) => {
      try {
        const problemSelectorParts: string[] = [];
        if (problem_selector) problemSelectorParts.push(problem_selector);
        if (status) problemSelectorParts.push(`status("${status}")`);
        if (severity_level) problemSelectorParts.push(`severityLevel("${severity_level}")`);

        const result = await client.paginate(
          "/api/v2/problems",
          {
            problemSelector: problemSelectorParts.join(",") || undefined,
            entitySelector: entity_selector,
            from,
            to,
            fields:
              "title,severityLevel,status,affectedEntities,impactLevel,startTime,endTime,rootCauseEntity",
          },
          "problems",
          max_results,
          10  // DT API limits pageSize to 10 when fields parameter is set
        );

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(result, {
                  endpoint: "/api/v2/problems",
                  status,
                  entitySelector: entity_selector,
                  from,
                  to,
                },
                {
                  includeRaw: include_raw,
                  maxItems: max_output_items,
                  itemMapper: compactProblem,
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

  server.tool(
    "dt_get_problem",
    "Get full details of a specific Dynatrace problem by ID. Returns evidence, impacted entities, Davis AI insights, root cause analysis, and recent comments.",
    {
      problem_id: z.string().describe('Problem ID in format P-XXXXXX (e.g. "P-12345678")'),
      fields: z
        .string()
        .optional()
        .default("evidenceDetails,impactAnalysis,recentComments,rootCauseEntity")
        .describe("Comma-separated fields to include"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw Dynatrace problem details instead of a compact summary"),
    },
    async ({ problem_id, fields, include_raw }) => {
      try {
        const item = await client.get(
          `/api/v2/problems/${encodeURIComponent(problem_id)}`,
          { fields }
        );
        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatSingle(item, {
                  endpoint: `/api/v2/problems/${problem_id}`,
                  fields,
                },
                {
                  includeRaw: include_raw,
                  itemMapper: compactProblem,
                  maxArrayItems: 8,
                  maxDepth: 4,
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
