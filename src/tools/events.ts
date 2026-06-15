import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import { compactEvent, formatResult, formatError, j } from "./shared.js";

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_list_events",
    "List Dynatrace events including Davis AI anomaly detections, deployments, configuration changes, and custom events. Filter by event type, entity selector, and time window.",
    {
      event_selector: z
        .string()
        .optional()
        .describe(
          'Event selector expression (e.g. "eventType(\\"DEPLOYMENT\\")", "entityId(\\"SERVICE-XXX\\")")'
        ),
      entity_selector: z
        .string()
        .optional()
        .describe("Entity selector to scope events to specific entities"),
      event_type: z
        .enum([
          "AVAILABILITY_EVENT",
          "CUSTOM_ALERT",
          "CUSTOM_ANNOTATION",
          "CUSTOM_CONFIGURATION",
          "CUSTOM_DEPLOYMENT",
          "ERROR_EVENT",
          "MARKED_FOR_TERMINATION",
          "PERFORMANCE_EVENT",
          "RESOURCE_CONTENTION_EVENT",
        ])
        .optional()
        .describe("Shortcut to filter by a specific event type"),
      from: z.string().optional().default("now-24h"),
      to: z.string().optional().default("now"),
      max_results: z.coerce.number().int().positive().max(500).optional().default(100),
      max_output_items: z.coerce
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .default(50)
        .describe("Maximum events returned in the MCP response"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw Dynatrace events instead of compact summaries"),
    },
    async ({
      event_selector,
      entity_selector,
      event_type,
      from,
      to,
      max_results,
      max_output_items,
      include_raw,
    }) => {
      try {
        const selectorParts: string[] = [];
        if (event_selector) selectorParts.push(event_selector);
        if (event_type) selectorParts.push(`eventType("${event_type}")`);
        if (entity_selector)
          selectorParts.push(`entitySelector(${JSON.stringify(entity_selector)})`);

        const result = await client.paginate(
          "/api/v2/events",
          {
            eventSelector: selectorParts.join(",") || undefined,
            from,
            to,
            fields: "eventId,title,eventType,entityId,startTime,endTime,properties",
          },
          "events",
          max_results
        );

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(result, {
                  endpoint: "/api/v2/events",
                  eventSelector: selectorParts.join(","),
                  from,
                  to,
                },
                {
                  includeRaw: include_raw,
                  maxItems: max_output_items,
                  itemMapper: compactEvent,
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
