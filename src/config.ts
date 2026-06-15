import { z } from "zod";

const envSchema = z.object({
  DYNATRACE_BASE_URL: z.string().url("DYNATRACE_BASE_URL must be a valid URL"),
  DYNATRACE_ACCESS_TOKEN: z.string().min(1, "DYNATRACE_ACCESS_TOKEN is required"),
  DT_MAX_RESULTS: z.coerce.number().int().positive().default(200),
  DT_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  DT_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(3),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    process.stderr.write(`[dynatrace-mcp] Configuration error:\n${issues}\n`);
    process.exit(1);
  }
  return result.data;
}
