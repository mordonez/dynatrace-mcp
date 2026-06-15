import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { DynatraceClient } from "../client.js";
import { formatError, j } from "./shared.js";

type ProblemItem = Record<string, unknown>;

interface RankedCount {
  key: string;
  count: number;
}

interface DurationSummary {
  median: number | null;
  p90: number | null;
  max: number | null;
}

export interface ProblemAnalysis {
  totalProblems: number;
  durationMinutes: DurationSummary;
  byTitle: RankedCount[];
  bySeverity: RankedCount[];
  byImpact: RankedCount[];
  byStatus: RankedCount[];
  byRootCause: RankedCount[];
  byAffectedEntity: RankedCount[];
  hottestDays: RankedCount[];
  titleDurations: Array<{
    title: string;
    count: number;
    avgMinutes: number;
    maxMinutes: number;
  }>;
  longest: Array<{
    displayId?: unknown;
    problemId?: unknown;
    title?: unknown;
    rootCause?: string;
    affectedEntity?: string;
    severityLevel?: unknown;
    impactLevel?: unknown;
    status?: unknown;
    durationMinutes: number | null;
    startTime?: unknown;
  }>;
}

export function analyzeProblemItems(items: ProblemItem[]): ProblemAnalysis {
  const byTitle = new Map<string, number>();
  const bySeverity = new Map<string, number>();
  const byImpact = new Map<string, number>();
  const byStatus = new Map<string, number>();
  const byRootCause = new Map<string, number>();
  const byAffectedEntity = new Map<string, number>();
  const byDay = new Map<string, number>();
  const durationByTitle = new Map<string, number[]>();
  const durations: number[] = [];

  for (const item of items) {
    increment(byTitle, stringValue(item.title));
    increment(bySeverity, stringValue(item.severityLevel));
    increment(byImpact, stringValue(item.impactLevel));
    increment(byStatus, stringValue(item.status));
    increment(byRootCause, rootCauseName(item));

    const duration = durationMinutes(item);
    if (duration !== null) {
      durations.push(duration);
      const title = stringValue(item.title);
      durationByTitle.set(title, [...(durationByTitle.get(title) ?? []), duration]);
    }

    if (typeof item.startTime === "number") {
      increment(byDay, new Date(item.startTime).toISOString().slice(0, 10));
    }

    for (const entity of affectedEntities(item)) {
      increment(byAffectedEntity, entity);
    }
  }

  durations.sort((a, b) => a - b);

  return {
    totalProblems: items.length,
    durationMinutes: {
      median: percentile(durations, 0.5),
      p90: percentile(durations, 0.9),
      max: durations.at(-1) ?? null,
    },
    byTitle: topCounts(byTitle),
    bySeverity: topCounts(bySeverity),
    byImpact: topCounts(byImpact),
    byStatus: topCounts(byStatus),
    byRootCause: topCounts(byRootCause),
    byAffectedEntity: topCounts(byAffectedEntity, 15),
    hottestDays: topCounts(byDay, 10),
    titleDurations: [...durationByTitle.entries()]
      .map(([title, values]) => ({
        title,
        count: values.length,
        avgMinutes: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
        maxMinutes: Math.max(...values),
      }))
      .sort((a, b) => b.count - a.count || b.maxMinutes - a.maxMinutes),
    longest: [...items]
      .sort((a, b) => (durationMinutes(b) ?? 0) - (durationMinutes(a) ?? 0))
      .slice(0, 12)
      .map((item) => ({
        displayId: item.displayId,
        problemId: item.problemId,
        title: item.title,
        rootCause: rootCauseName(item),
        affectedEntity: affectedEntities(item)[0],
        severityLevel: item.severityLevel,
        impactLevel: item.impactLevel,
        status: item.status,
        durationMinutes: durationMinutes(item),
        startTime: item.startTime,
      })),
  };
}

export function register(server: McpServer, client: DynatraceClient): void {
  server.tool(
    "dt_analyze_problems",
    "Analyze Dynatrace problems over a time window and return compact aggregate patterns. Prefer this over listing many raw problems when looking for trends or root causes.",
    {
      days: z.coerce
        .number()
        .int()
        .positive()
        .max(180)
        .optional()
        .default(30)
        .describe("Lookback window in days, max 180"),
      chunk_days: z.coerce
        .number()
        .int()
        .positive()
        .max(30)
        .optional()
        .default(15)
        .describe("Chunk size for paginated problem queries"),
      entity_selector: z
        .string()
        .optional()
        .describe("Optional Dynatrace entitySelector to scope the analysis"),
      max_results_per_chunk: z.coerce
        .number()
        .int()
        .positive()
        .max(500)
        .optional()
        .default(500)
        .describe("Maximum problems fetched per status and chunk"),
    },
    async ({ days, chunk_days, entity_selector, max_results_per_chunk }) => {
      try {
        const byId = new Map<string, ProblemItem>();
        const chunks: Array<{
          from: string;
          to: string;
          closed: number;
          open: number;
          fetched: number;
        }> = [];

        for (let end = 0; end < days; end += chunk_days) {
          const start = Math.min(end + chunk_days, days);
          const from = `now-${start}d`;
          const to = end === 0 ? "now" : `now-${end}d`;
          const [closed, open] = await Promise.all([
            fetchProblems(client, "CLOSED", from, to, entity_selector, max_results_per_chunk),
            fetchProblems(client, "OPEN", from, to, entity_selector, max_results_per_chunk),
          ]);

          for (const item of [...closed.items, ...open.items]) {
            byId.set(problemKey(item), item as ProblemItem);
          }

          chunks.push({
            from,
            to,
            closed: closed.totalCount,
            open: open.totalCount,
            fetched: closed.items.length + open.items.length,
          });
        }

        const analysis = analyzeProblemItems([...byId.values()]);
        return {
          content: [
            {
              type: "text" as const,
              text: j({
                window: { days, chunkDays: chunk_days, entitySelector: entity_selector },
                chunks,
                ...analysis,
                _meta: {
                  endpoint: "/api/v2/problems",
                  responseMode: "aggregate",
                  note: "Use dt_list_problems or dt_get_problem only when raw details are needed.",
                },
              }),
            },
          ],
        };
      } catch (error) {
        return { content: [{ type: "text" as const, text: formatError(error) }] };
      }
    }
  );
}

async function fetchProblems(
  client: DynatraceClient,
  status: "OPEN" | "CLOSED",
  from: string,
  to: string,
  entitySelector: string | undefined,
  maxResults: number
) {
  return client.paginate<ProblemItem>(
    "/api/v2/problems",
    {
      problemSelector: `status("${status}")`,
      entitySelector,
      from,
      to,
      fields:
        "title,severityLevel,status,affectedEntities,impactLevel,startTime,endTime,rootCauseEntity",
    },
    "problems",
    maxResults,
    10
  );
}

function increment(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function topCounts(map: Map<string, number>, limit = 12): RankedCount[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

function percentile(values: number[], ratio: number): number | null {
  if (values.length === 0) return null;
  return values[Math.floor(values.length * ratio)] ?? values.at(-1) ?? null;
}

function durationMinutes(item: ProblemItem): number | null {
  if (typeof item.startTime !== "number" || typeof item.endTime !== "number") return null;
  return Math.round((item.endTime - item.startTime) / 60000);
}

function rootCauseName(item: ProblemItem): string {
  const root = item.rootCauseEntity;
  if (isRecord(root) && typeof root.name === "string") return root.name;
  return "(no root cause)";
}

function affectedEntities(item: ProblemItem): string[] {
  if (!Array.isArray(item.affectedEntities)) return [];
  return item.affectedEntities
    .map((entity) => {
      if (!isRecord(entity)) return undefined;
      if (typeof entity.name === "string") return entity.name;
      const id = entity.entityId;
      if (isRecord(id) && typeof id.id === "string") return id.id;
      return undefined;
    })
    .filter((value): value is string => !!value);
}

function problemKey(item: ProblemItem): string {
  return stringValue(item.problemId) !== "(none)"
    ? stringValue(item.problemId)
    : `${stringValue(item.displayId)}-${stringValue(item.startTime)}`;
}

function stringValue(value: unknown): string {
  if (value === undefined || value === null || value === "") return "(none)";
  return String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
