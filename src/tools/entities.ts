import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import { compactEntity, formatResult, formatSingle, formatError, j } from "./shared.js";

const ENTITY_TYPE_VALUES = [
  "HOST",
  "SERVICE",
  "PROCESS_GROUP",
  "DATABASE_SERVICE",
  "APPLICATION",
  "SYNTHETIC_TEST",
  "CLOUD_APPLICATION",
  "KUBERNETES_CLUSTER",
  "KUBERNETES_NODE",
] as const;

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_list_entities",
    "List Dynatrace entities with full entity selector support. Use dt_discover_entities first to find the right selector. Supports all entity types: HOST, SERVICE, PROCESS_GROUP, DATABASE_SERVICE, etc.",
    {
      entity_selector: z
        .string()
        .optional()
        .describe(
          'Full DT entitySelector expression (e.g. "type(PROCESS_GROUP),tag(\\"env:prod\\")")'
        ),
      entity_type: z
        .enum(ENTITY_TYPE_VALUES)
        .optional()
        .describe("Shortcut: filter by entity type without writing a full selector"),
      name_contains: z
        .string()
        .optional()
        .describe("Further filter by partial name match"),
      fields: z
        .string()
        .optional()
        .default("tags,properties,fromRelationships,toRelationships")
        .describe(
          "Additional fields beyond defaults (entityId/displayName/type always returned). Valid: tags, properties, managementZones, fromRelationships, toRelationships, firstSeenTms, lastSeenTms, icon"
        ),
      from: z.string().optional().default("now-3h"),
      to: z.string().optional().default("now"),
      max_results: z.coerce.number().int().positive().max(500).optional().default(100),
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
        .describe("Return raw Dynatrace entities instead of compact summaries"),
    },
    async ({
      entity_selector,
      entity_type,
      name_contains,
      fields,
      from,
      to,
      max_results,
      max_output_items,
      include_raw,
    }) => {
      try {
        let selector = entity_selector;
        if (!selector) {
          const parts: string[] = [];
          if (entity_type) parts.push(`type(${entity_type})`);
          if (name_contains) parts.push(`entityName.contains("${name_contains}")`);
          selector = parts.length > 0 ? parts.join(",") : undefined;
        }

        const result = await client.paginate(
          "/api/v2/entities",
          { entitySelector: selector, fields, from, to },
          "entities",
          max_results
        );

        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatResult(result, {
                  endpoint: "/api/v2/entities",
                  entitySelector: selector,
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

  server.tool(
    "dt_get_entity",
    "Get full details of a specific Dynatrace entity by its entityId. Returns tags, properties, and relationships to other entities.",
    {
      entity_id: z
        .string()
        .describe(
          'Entity ID (e.g. "PROCESS_GROUP-ABCDEF123456", "SERVICE-ABCDEF123456")'
        ),
      fields: z
        .string()
        .optional()
        .default("tags,properties,fromRelationships,toRelationships")
        .describe(
          "Additional fields beyond defaults. Valid: tags, properties, managementZones, fromRelationships, toRelationships, firstSeenTms, lastSeenTms, icon"
        ),
      from: z.string().optional().default("now-3h"),
      to: z.string().optional().default("now"),
      include_raw: z
        .boolean()
        .optional()
        .default(false)
        .describe("Return raw Dynatrace entity details instead of a compact summary"),
    },
    async ({ entity_id, fields, from, to, include_raw }) => {
      try {
        const item = await client.get(
          `/api/v2/entities/${encodeURIComponent(entity_id)}`,
          { fields, from, to }
        );
        return {
          content: [
            {
              type: "text" as const,
              text: j(
                formatSingle(item, {
                  endpoint: `/api/v2/entities/${entity_id}`,
                  fields,
                },
                {
                  includeRaw: include_raw,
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
