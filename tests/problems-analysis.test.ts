import { describe, expect, it } from "vitest";
import { analyzeProblemItems } from "../src/tools/analysis.js";

describe("problem analysis", () => {
  it("aggregates problem patterns without returning raw problem payloads", () => {
    const result = analyzeProblemItems([
      {
        problemId: "1",
        displayId: "P-1",
        title: "Failure rate increase",
        severityLevel: "ERROR",
        impactLevel: "SERVICES",
        status: "CLOSED",
        startTime: 1000,
        endTime: 61000,
        rootCauseEntity: { name: "liferay-*", entityId: { id: "SERVICE-1" } },
        affectedEntities: [{ name: "liferay-*", entityId: { id: "SERVICE-1" } }],
      },
      {
        problemId: "2",
        displayId: "P-2",
        title: "Failure rate increase",
        severityLevel: "ERROR",
        impactLevel: "SERVICES",
        status: "CLOSED",
        startTime: 1000,
        endTime: 121000,
        rootCauseEntity: { name: "liferay-*", entityId: { id: "SERVICE-1" } },
        affectedEntities: [{ name: "layout-type-controller-content" }],
      },
      {
        problemId: "3",
        displayId: "P-3",
        title: "Long garbage-collection time",
        severityLevel: "RESOURCE_CONTENTION",
        impactLevel: "INFRASTRUCTURE",
        status: "OPEN",
        startTime: 1000,
        endTime: 181000,
        rootCauseEntity: { name: "tomcat liferay-*", entityId: { id: "PROCESS_GROUP-1" } },
        affectedEntities: [{ name: "tomcat liferay-* (pod-1)" }],
      },
    ]);

    expect(result.totalProblems).toBe(3);
    expect(result.durationMinutes).toMatchObject({ median: 2, p90: 3, max: 3 });
    expect(result.byTitle).toEqual([
      { key: "Failure rate increase", count: 2 },
      { key: "Long garbage-collection time", count: 1 },
    ]);
    expect(result.byRootCause[0]).toEqual({ key: "liferay-*", count: 2 });
    expect(result.longest[0]).toMatchObject({
      displayId: "P-3",
      title: "Long garbage-collection time",
      durationMinutes: 3,
    });
  });
});
