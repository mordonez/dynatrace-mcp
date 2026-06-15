import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import { compactEntity, formatError, formatResult, j } from "./shared.js";

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_discover_entities",
    "Discover Dynatrace entities by type and/or name. Use this as the starting point to identify the correct entitySelector before making filtered queries. Returns entityId, displayName, type, and tags.",
    {
      entity_type: z
        .enum([
          "HOST",
          "SERVICE",
          "PROCESS_GROUP",
          "DATABASE_SERVICE",
          "APPLICATION",
        ])
        .optional()
        .describe("Entity type to filter by (omit to search across all types)"),
      name_contains: z
        .string()
        .optional()
        .describe('Partial name match, case-insensitive (e.g. "liferay", "portal")'),
      tags: z
        .string()
        .optional()
        .describe('Comma-separated tags to filter by (e.g. "env:prod,app:liferay")'),
      from: z
        .string()
        .optional()
        .default("now-3h")
        .describe("Time window start (e.g. now-3h, now-24h, 2024-01-01T00:00:00Z)"),
      to: z.string().optional().default("now").describe("Time window end"),
      max_results: z.coerce
        .number()
        .int()
        .positive()
        .max(500)
        .optional()
        .default(50)
        .describe("Maximum results (default 50, max 500)"),
      max_output_items: z.coerce
        .number()
        .int()
        .positive()
        .max(200)
        .optional()
        .default(50)
        .describe("Maximum entities returned in the MCP response"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw Dynatrace entities instead of compact summaries"),
    },
    async ({
      entity_type,
      name_contains,
      tags,
      from,
      to,
      max_results,
      max_output_items,
      include_raw,
    }) => {
      try {
        const buildSelector = (type: string): string => {
          const parts: string[] = [`type(${type})`];
          if (name_contains) parts.push(`entityName.contains("${name_contains}")`);
          if (tags) {
            for (const tag of tags.split(",")) parts.push(`tag("${tag.trim()}")`);
          }
          return parts.join(",");
        };

        const DISCOVERY_TYPES = [
          "PROCESS_GROUP",
          "SERVICE",
          "HOST",
          "PROCESS_GROUP_INSTANCE",
        ] as const;

        let items: unknown[] = [];
        let totalCount = 0;
        let hasMore = false;
        const usedSelectors: string[] = [];

        const typesToSearch = entity_type ? [entity_type] : DISCOVERY_TYPES;
        const perTypeLimit = entity_type
          ? max_results
          : Math.ceil(max_results / typesToSearch.length);

        const results = await Promise.all(
          typesToSearch.map((t) => {
            const sel = buildSelector(t);
            usedSelectors.push(sel);
            return client.paginate(
              "/api/v2/entities",
              { entitySelector: sel, from, to, fields: "tags,properties" },
              "entities",
              perTypeLimit
            );
          })
        );

        for (const r of results) {
          items = items.concat(r.items);
          totalCount += r.totalCount;
          if (r.hasMore) hasMore = true;
        }

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(
                  { totalCount, hasMore, items },
                  {
                    endpoint: "/api/v2/entities",
                    selectors: usedSelectors,
                    from,
                    to,
                  },
                  {
                    includeRaw: include_raw,
                    maxItems: max_output_items,
                    itemMapper: compactEntity,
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
