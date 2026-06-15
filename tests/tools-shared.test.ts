import { describe, expect, it } from "vitest";
import {
  compactValue,
  formatResult,
  summarizeMetricSeries,
} from "../src/tools/shared.js";

describe("tool response compaction", () => {
  it("truncates long strings, arrays, and deep objects", () => {
    const compacted = compactValue(
      {
        message: "x".repeat(30),
        items: [1, 2, 3, 4],
        nested: { a: { b: { c: "hidden" } } },
      },
      { maxStringLength: 10, maxArrayItems: 2, maxDepth: 2 }
    ) as Record<string, unknown>;

    expect(compacted.message).toBe("xxxxxxxxxx... [truncated 20 chars]");
    expect(compacted.items).toEqual([1, 2, { _truncated: 2 }]);
    expect(compacted.nested).toEqual({ a: "[Object truncated]" });
  });

  it("limits formatted result items by default while preserving totals", () => {
    const formatted = formatResult(
      {
        totalCount: 100,
        hasMore: true,
        items: [{ id: 1 }, { id: 2 }, { id: 3 }],
      },
      { endpoint: "/api/v2/test" },
      { maxItems: 2 }
    );

    expect(formatted.totalCount).toBe(100);
    expect(formatted.items).toEqual([{ id: 1 }, { id: 2 }]);
    expect(formatted._meta).toMatchObject({
      returnedItems: 2,
      omittedItems: 1,
      responseMode: "compact",
    });
  });

  it("summarizes metric datapoints instead of returning the full series", () => {
    const summary = summarizeMetricSeries({
      metricId: "builtin:host.cpu.usage",
      dimensionMap: { "dt.entity.host": "HOST-1" },
      data: [
        {
          dimensions: ["HOST-1"],
          timestamps: [1000, 2000, 3000],
          values: [10, 20, 30],
        },
      ],
    }) as Record<string, unknown>;

    expect(summary).toMatchObject({
      metricId: "builtin:host.cpu.usage",
      dataPointCount: 3,
      min: 10,
      max: 30,
      avg: 20,
      latest: { timestamp: 3000, value: 30 },
    });
    expect(summary).not.toHaveProperty("data");
  });
});
