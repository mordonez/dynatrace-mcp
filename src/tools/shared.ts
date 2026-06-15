import { DynatraceApiError, ScopeError } from "../errors.js";
import type { PaginatedResult } from "../client.js";

export interface CompactOptions {
  maxArrayItems?: number;
  maxDepth?: number;
  maxObjectKeys?: number;
  maxStringLength?: number;
}

export interface FormatOptions<T> extends CompactOptions {
  includeRaw?: boolean;
  maxItems?: number;
  itemMapper?: (item: T) => unknown;
}

const DEFAULT_COMPACT_OPTIONS: Required<CompactOptions> = {
  maxArrayItems: 5,
  maxDepth: 4,
  maxObjectKeys: 30,
  maxStringLength: 300,
};

export function formatResult<T>(
  result: PaginatedResult<T>,
  meta: Record<string, unknown>,
  options: FormatOptions<T> = {}
): Record<string, unknown> {
  const maxItems = options.maxItems ?? 50;
  const visibleItems = result.items.slice(0, maxItems);
  const items = options.includeRaw
    ? visibleItems
    : visibleItems.map((item) =>
        options.itemMapper
          ? options.itemMapper(item)
          : compactValue(item, options)
      );

  return {
    totalCount: result.totalCount,
    hasMore: result.hasMore,
    items,
    _meta: {
      ...meta,
      responseMode: options.includeRaw ? "raw" : "compact",
      returnedItems: visibleItems.length,
      omittedItems: Math.max(result.items.length - visibleItems.length, 0),
      maxOutputItems: maxItems,
      rawAvailable: !options.includeRaw,
    },
  };
}

export function formatSingle<T>(
  item: T,
  meta: Record<string, unknown>,
  options: FormatOptions<T> = {}
): Record<string, unknown> {
  return {
    item: options.includeRaw
      ? item
      : options.itemMapper
        ? options.itemMapper(item)
        : compactValue(item, options),
    _meta: {
      ...meta,
      responseMode: options.includeRaw ? "raw" : "compact",
      rawAvailable: !options.includeRaw,
    },
  };
}

export function compactValue(
  value: unknown,
  options: CompactOptions = {},
  depth = 0
): unknown {
  const opts = { ...DEFAULT_COMPACT_OPTIONS, ...options };

  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.length <= opts.maxStringLength) return value;
    return `${value.slice(0, opts.maxStringLength)}... [truncated ${
      value.length - opts.maxStringLength
    } chars]`;
  }
  if (typeof value !== "object") return value;
  if (depth >= opts.maxDepth) return Array.isArray(value) ? "[Array truncated]" : "[Object truncated]";

  if (Array.isArray(value)) {
    const items = value
      .slice(0, opts.maxArrayItems)
      .map((item) => compactValue(item, opts, depth + 1));
    if (value.length > opts.maxArrayItems) {
      items.push({ _truncated: value.length - opts.maxArrayItems });
    }
    return items;
  }

  const entries = Object.entries(value as Record<string, unknown>);
  const compacted: Record<string, unknown> = {};
  for (const [key, item] of entries.slice(0, opts.maxObjectKeys)) {
    compacted[key] = compactValue(item, opts, depth + 1);
  }
  if (entries.length > opts.maxObjectKeys) {
    compacted._truncatedKeys = entries.length - opts.maxObjectKeys;
  }
  return compacted;
}

export function compactEntity(item: unknown): Record<string, unknown> {
  const entity = item as Record<string, unknown>;
  const tags = Array.isArray(entity.tags) ? entity.tags : [];
  const properties = isRecord(entity.properties) ? entity.properties : {};

  return {
    entityId: entity.entityId,
    displayName: entity.displayName,
    type: entity.type,
    tagCount: tags.length,
    tags: compactValue(tags, { maxArrayItems: 5, maxDepth: 2 }),
    propertyKeys: Object.keys(properties).slice(0, 12),
    relationshipCounts: relationshipCounts(entity),
  };
}

export function compactProblem(item: unknown): Record<string, unknown> {
  const problem = item as Record<string, unknown>;
  const affected = Array.isArray(problem.affectedEntities)
    ? problem.affectedEntities
    : [];
  const root = isRecord(problem.rootCauseEntity) ? problem.rootCauseEntity : undefined;

  return {
    problemId: problem.problemId,
    displayId: problem.displayId,
    title: problem.title,
    severityLevel: problem.severityLevel,
    status: problem.status,
    impactLevel: problem.impactLevel,
    startTime: problem.startTime,
    endTime: problem.endTime,
    durationMinutes: durationMinutes(problem.startTime, problem.endTime),
    rootCause: root
      ? {
          id: isRecord(root.entityId) ? root.entityId.id : undefined,
          name: root.name,
        }
      : undefined,
    affectedEntityCount: affected.length,
    affectedEntities: affected.slice(0, 5).map((entity) => {
      const e = entity as Record<string, unknown>;
      return {
        id: isRecord(e.entityId) ? e.entityId.id : undefined,
        name: e.name,
      };
    }),
  };
}

export function compactEvent(item: unknown): Record<string, unknown> {
  const event = item as Record<string, unknown>;
  return {
    eventId: event.eventId,
    title: event.title,
    eventType: event.eventType,
    entityId: event.entityId,
    startTime: event.startTime,
    endTime: event.endTime,
    properties: compactValue(event.properties, {
      maxArrayItems: 5,
      maxDepth: 2,
      maxObjectKeys: 12,
      maxStringLength: 160,
    }),
  };
}

export function compactMetricDescriptor(item: unknown): Record<string, unknown> {
  const metric = item as Record<string, unknown>;
  return {
    metricId: metric.metricId,
    displayName: metric.displayName,
    description: compactValue(metric.description, { maxStringLength: 180 }),
    unit: metric.unit,
    entityType: metric.entityType,
    dimensions: Array.isArray(metric.dimensionDefinitions)
      ? metric.dimensionDefinitions.slice(0, 8).map((dimension) => {
          const d = dimension as Record<string, unknown>;
          return { key: d.key, name: d.name, type: d.type };
        })
      : undefined,
  };
}

export function summarizeMetricSeries(item: unknown): Record<string, unknown> {
  const series = item as Record<string, unknown>;
  const points = extractMetricPoints(series);
  const values = points
    .map((point) => point.value)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const latest = [...points]
    .reverse()
    .find((point) => typeof point.value === "number" && Number.isFinite(point.value));

  return {
    metricId: series.metricId,
    dimensions: series.dimensionMap ?? series.dimensions,
    dataPointCount: points.length,
    firstTimestamp: points[0]?.timestamp,
    latest: latest
      ? { timestamp: latest.timestamp, value: latest.value }
      : undefined,
    min: values.length ? Math.min(...values) : undefined,
    max: values.length ? Math.max(...values) : undefined,
    avg: values.length
      ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3))
      : undefined,
  };
}

function extractMetricPoints(series: Record<string, unknown>): Array<{
  timestamp: number;
  value: number | null;
}> {
  if (Array.isArray(series.dataPoints)) {
    return series.dataPoints
      .filter(Array.isArray)
      .map((point) => ({
        timestamp: Number(point[0]),
        value: point[1] === null ? null : Number(point[1]),
      }));
  }

  const data = Array.isArray(series.data) ? series.data : [];
  return data.flatMap((entry) => {
    const record = entry as Record<string, unknown>;
    const timestamps = Array.isArray(record.timestamps) ? record.timestamps : [];
    const values = Array.isArray(record.values) ? record.values : [];
    return timestamps.map((timestamp, index) => ({
      timestamp: Number(timestamp),
      value: values[index] === null || values[index] === undefined
        ? null
        : Number(values[index]),
    }));
  });
}

function relationshipCounts(entity: Record<string, unknown>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const key of ["fromRelationships", "toRelationships"]) {
    const relationships = isRecord(entity[key]) ? entity[key] : {};
    result[key] = Object.values(relationships).reduce<number>(
      (sum, value) => sum + (Array.isArray(value) ? value.length : 0),
      0
    );
  }
  return result;
}

function durationMinutes(startTime: unknown, endTime: unknown): number | undefined {
  if (typeof startTime !== "number" || typeof endTime !== "number") return undefined;
  return Math.round((endTime - startTime) / 60000);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function formatError(error: unknown): string {
  if (error instanceof ScopeError) {
    return j({
      error: "ScopeError",
      statusCode: 403,
      message: error.message,
      requiredScope: error.requiredScope,
      hint: `This operation requires the '${error.requiredScope}' scope on the API token.`,
    });
  }
  if (error instanceof DynatraceApiError) {
    return j({
      error: "DynatraceApiError",
      statusCode: error.statusCode,
      message: error.message,
      ...(error.statusCode === 400 && {
        hint: "Check your entitySelector syntax — use dt_discover_entities to browse valid entity types and names.",
      }),
    });
  }
  return j({
    error: "UnexpectedError",
    message: error instanceof Error ? error.message : String(error),
  });
}

export function j(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
