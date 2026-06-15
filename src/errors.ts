export class DynatraceApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly errorCode?: string
  ) {
    super(message);
    this.name = "DynatraceApiError";
  }
}

export class ScopeError extends DynatraceApiError {
  constructor(
    public readonly requiredScope: string,
    message: string
  ) {
    super(403, message);
    this.name = "ScopeError";
  }
}
