# dynatrace-mcp

A small homemade [MCP](https://modelcontextprotocol.io/docs/getting-started/intro) server for basic Dynatrace API v2 observability.

This project exists because in some Dynatrace tenants the [official Dynatrace MCP server](https://github.com/dynatrace-oss/dynatrace-mcp) cannot be used due to tenant restrictions. This server is a simple fallback that only needs a Dynatrace environment URL and an API token.

It is intentionally basic. It is useful to get a quick view of what is happening in a Dynatrace environment, but the [official Dynatrace MCP server](https://github.com/dynatrace-oss/dynatrace-mcp) is the better option when your tenant allows it.

## What It Does

The server exposes a small set of read-only MCP tools:

- `dt_discover_entities`
- `dt_list_entities`
- `dt_get_entity`
- `dt_list_problems`
- `dt_get_problem`
- `dt_analyze_problems`
- `dt_query_metrics`
- `dt_list_metrics`
- `dt_list_events`
- `dt_list_slos`

Responses are compact by default to avoid wasting LLM context. Most list tools support:

- `max_output_items`: limits how many items are returned to the LLM.
- `include_raw: true`: returns raw Dynatrace payloads when you really need them.

For trend analysis, prefer `dt_analyze_problems` over fetching many raw problems.

## Requirements

- Node.js 18+
- A Dynatrace API token
- A Dynatrace environment URL, for example:

```text
https://abc12345.live.dynatrace.com
```

The token needs the scopes for the data you want to read. Common scopes:

- `entities.read`
- `problems.read`
- `metrics.read`
- `events.read`
- `slo.read`

See [Access tokens — Dynatrace Docs](https://docs.dynatrace.com/docs/manage/identity-access-management/access-tokens-and-oauth-clients/access-tokens) for how to create a token with the right scopes.

This MCP does not use Platform/Grail tokens.

## Install

```bash
git clone https://github.com/mordonez/dynatrace-mcp.git
cd dynatrace-mcp
npm install
npm run build
```

## Configure

Set these environment variables in your MCP client configuration:

```text
DYNATRACE_BASE_URL=https://your-tenant-id.live.dynatrace.com
DYNATRACE_ACCESS_TOKEN=dt0c01.xxxxx
```

Optional:

```text
DT_MAX_RESULTS=200
DT_REQUEST_TIMEOUT_MS=30000
DT_MAX_RETRIES=3
```

## Claude Desktop Example

Windows example:

```json
{
  "mcpServers": {
    "dynatrace": {
      "command": "node",
      "args": ["C:/path/to/dynatrace-mcp/dist/index.js"],
      "env": {
        "DYNATRACE_BASE_URL": "https://your-tenant-id.live.dynatrace.com",
        "DYNATRACE_ACCESS_TOKEN": "dt0c01.xxxxx"
      }
    }
  }
}
```

macOS/Linux example:

```json
{
  "mcpServers": {
    "dynatrace": {
      "command": "node",
      "args": ["/path/to/dynatrace-mcp/dist/index.js"],
      "env": {
        "DYNATRACE_BASE_URL": "https://your-tenant-id.live.dynatrace.com",
        "DYNATRACE_ACCESS_TOKEN": "dt0c01.xxxxx"
      }
    }
  }
}
```

## Test The MCP

With `DYNATRACE_BASE_URL` and `DYNATRACE_ACCESS_TOKEN` set:

```bash
npm run build
npm run test:mcp
```

Unit tests:

```bash
npm test
```

## Example Prompts

```text
Use Dynatrace to list open problems from the last 2 hours.
```

```text
Analyze Dynatrace problems from the last 30 days and tell me the common patterns.
```

```text
Find services with "liferay" in their name and summarize recent response time metrics.
```

## Limitations

This is not a full Dynatrace integration.

- It only uses Dynatrace API v2 read endpoints.
- It does not support Grail/DQL, distributed traces, notebooks, dashboards, ownership, or advanced platform features.
- It is not an official Dynatrace project.
- It is intended for quick operational visibility, not deep observability workflows.

If your tenant supports the official Dynatrace MCP server, use that instead.

## Related

- [Model Context Protocol — Introduction](https://modelcontextprotocol.io/docs/getting-started/intro) — what MCP is and how it works
- [MCP Quickstart for Claude Desktop](https://modelcontextprotocol.io/quickstart/user) — how to configure MCP servers in Claude Desktop
- [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) — the SDK this server is built on
- [Official Dynatrace MCP server](https://github.com/dynatrace-oss/dynatrace-mcp) — use this when your tenant allows it
- [Dynatrace API v2 Reference](https://docs.dynatrace.com/docs/dynatrace-api) — full API documentation
- [Dynatrace Access Tokens](https://docs.dynatrace.com/docs/manage/identity-access-management/access-tokens-and-oauth-clients/access-tokens) — how to create and scope API tokens

## Development

```bash
npm install
npm test
npm run build
```

The server uses stdio transport:

```bash
npm start
```

## License

MIT
