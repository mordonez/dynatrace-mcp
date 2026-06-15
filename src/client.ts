import type { Config } from "./config.js";
import { DynatraceApiError, ScopeError } from "./errors.js";

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  hasMore: boolean;
}

type QueryParams = Record<string, string | number | boolean | undefined | null>;

export class DynatraceClient {
  private readonly baseUrl: string;
  private readonly token: string;
  readonly maxResults: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(
    config: Pick<
      Config,
      | "DYNATRACE_BASE_URL"
      | "DYNATRACE_ACCESS_TOKEN"
      | "DT_MAX_RESULTS"
      | "DT_REQUEST_TIMEOUT_MS"
      | "DT_MAX_RETRIES"
    >
  ) {
    this.baseUrl = config.DYNATRACE_BASE_URL.replace(/\/$/, "");
    this.token = config.DYNATRACE_ACCESS_TOKEN;
    this.maxResults = config.DT_MAX_RESULTS;
    this.timeoutMs = config.DT_REQUEST_TIMEOUT_MS;
    this.maxRetries = config.DT_MAX_RETRIES;
  }

  async get<T>(path: string, params?: QueryParams): Promise<T> {
    return this.requestWithRetry<T>(this.buildUrl(path, params));
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    return this.requestWithRetry<T>(this.buildUrl(path), {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async paginate<T>(
    path: string,
    params: QueryParams,
    itemsKey: string,
    maxResults = this.maxResults,
    pageSize = 50
  ): Promise<PaginatedResult<T>> {
    const allItems: T[] = [];
    let nextPageKey: string | undefined;
    let totalCount = 0;

    do {
      const queryParams: QueryParams = nextPageKey
        ? { nextPageKey }
        : { ...params, pageSize: Math.min(pageSize, maxResults - allItems.length) };

      const response = await this.requestWithRetry<Record<string, unknown>>(
        this.buildUrl(path, queryParams)
      );

      totalCount = (response.totalCount as number) ?? allItems.length;
      const page = (response[itemsKey] as T[]) ?? [];
      allItems.push(...page);
      nextPageKey = response.nextPageKey as string | undefined;
    } while (nextPageKey && allItems.length < maxResults);

    return { items: allItems, totalCount, hasMore: !!nextPageKey };
  }

  private buildUrl(path: string, params?: QueryParams): string {
    const url = new URL(`${this.baseUrl}${path}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  private async requestWithRetry<T>(
    url: string,
    init: Omit<RequestInit, "headers" | "signal"> = {},
    attempt = 0
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Api-Token ${this.token}`,
          "Content-Type": "application/json",
        },
        signal: controller.signal,
      });

      if (
        (response.status === 429 || response.status >= 500) &&
        attempt < this.maxRetries
      ) {
        const retryAfter = response.headers.get("Retry-After");
        const delay = retryAfter
          ? parseInt(retryAfter, 10) * 1000
          : Math.pow(2, attempt) * 1000;
        await this.sleep(delay);
        return this.requestWithRetry<T>(url, init, attempt + 1);
      }

      if (!response.ok) {
        let message = `HTTP ${response.status}`;
        let errorCode: string | undefined;
        const contentType = response.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          try {
            const body = (await response.json()) as {
              error?: {
                message?: string;
                constraintViolations?: { message: string }[];
              };
              message?: string;
              errorCode?: string;
            };
            const dtMsg = body.error?.message ?? body.message;
            const violations = body.error?.constraintViolations
              ?.map((v) => v.message)
              .join("; ");
            message = violations ? `${dtMsg}: ${violations}` : dtMsg ?? message;
            errorCode = body.errorCode;
          } catch {
            /* keep default */
          }
        }
        if (response.status === 403) {
          throw new ScopeError(this.inferMissingScope(message, url), message);
        }
        throw new DynatraceApiError(response.status, message, errorCode);
      }

      return response.json() as Promise<T>;
    } catch (err) {
      if (err instanceof DynatraceApiError) throw err;
      if ((err as Error).name === "AbortError") {
        throw new DynatraceApiError(
          408,
          `Request timed out after ${this.timeoutMs}ms`
        );
      }
      throw new DynatraceApiError(
        0,
        `Network error: ${(err as Error).message}`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private inferMissingScope(message: string, url: string): string {
    const lower = message.toLowerCase();
    if (lower.includes("metric")) return "metrics.read";
    if (lower.includes("problem")) return "problems.read";
    if (lower.includes("event")) return "events.read";
    if (lower.includes("slo")) return "slo.read";
    if (lower.includes("setting")) return "settings.read";
    return "entities.read";
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
