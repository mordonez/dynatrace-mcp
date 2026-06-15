import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import {
  compactMetricDescriptor,
  formatResult,
  formatError,
  j,
  summarizeMetricSeries,
} from "./shared.js";

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_query_metrics",
    "Query metric time series data from Dynatrace. Use metricSelector for specific metrics (e.g. builtin:host.cpu.usage, builtin:jvm.memory.used). Combine with entitySelector to scope to Liferay entities.",
    {
      metric_selector: z
        .string()
        .describe(
          'Metric selector (e.g. "builtin:host.cpu.usage", "builtin:jvm.memory.used:splitBy(dt.entity.process_group)", "builtin:service.response.time")'
        ),
      resolution: z
        .enum(["1m", "5m", "15m", "30m", "1h", "2h", "6h", "1d"])
        .optional()
        .default("5m")
        .describe("Data point resolution (default: 5m)"),
      from: z.string().optional().default("now-1h").describe("Time window start (default: now-1h)"),
      to: z.string().optional().default("now"),
      entity_selector: z
        .string()
        .optional()
        .describe(
          'Scope metrics to specific entities (e.g. type(PROCESS_GROUP),entityName.contains("liferay"))'
        ),
      max_results: z.coerce
        .number()
        .int()
        .positive()
        .max(1000)
        .optional()
        .default(200)
        .describe("Max data points"),
      max_output_items: z.coerce
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .default(50)
        .describe("Maximum series returned in the MCP response"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw metric datapoints instead of statistical summaries"),
    },
    async ({
      metric_selector,
      resolution,
      from,
      to,
      entity_selector,
      max_results,
      max_output_items,
      include_raw,
    }) => {
      try {
        const result = await client.paginate(
          "/api/v2/metrics/query",
          {
            metricSelector: metric_selector,
            resolution,
            from,
            to,
            entitySelector: entity_selector,
          },
          "result",
          max_results
        );

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(result, {
                  endpoint: "/api/v2/metrics/query",
                  metricSelector: metric_selector,
                  resolution,
                  from,
                  to,
                  entitySelector: entity_selector,
                },
                {
                  includeRaw: include_raw,
                  maxItems: max_output_items,
                  itemMapper: summarizeMetricSeries,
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
    "dt_list_metrics",
    "Browse available metrics in the Dynatrace tenant. Filter by prefix or free-text search. Useful for discovering JVM, database, HTTP, and infrastructure metrics available for Liferay monitoring.",
    {
      metric_selector: z
        .string()
        .optional()
        .describe(
          'Filter by metric key prefix or pattern (e.g. "builtin:jvm.*", "builtin:service.*", "builtin:host.*")'
        ),
      text: z
        .string()
        .optional()
        .describe("Free-text search across metric name and description"),
      fields: z
        .string()
        .optional()
        .default("metricId,displayName,description,unit,entityType,dimensionDefinitions")
        .describe("Fields to include per metric"),
      max_results: z.coerce.number().int().positive().max(500).optional().default(100),
      max_output_items: z.coerce
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .default(50)
        .describe("Maximum metrics returned in the MCP response"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw metric descriptors instead of compact summaries"),
    },
    async ({ metric_selector, text, fields, max_results, max_output_items, include_raw }) => {
      try {
        const result = await client.paginate(
          "/api/v2/metrics",
          { metricSelector: metric_selector, text, fields },
          "metrics",
          max_results
        );

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(result, {
                  endpoint: "/api/v2/metrics",
                  metricSelector: metric_selector,
                  text,
                },
                {
                  includeRaw: include_raw,
                  maxItems: max_output_items,
                  itemMapper: compactMetricDescriptor,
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
