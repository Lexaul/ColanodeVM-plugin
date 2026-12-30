# Colanode Task Aggregator Plugin

Read-only sidecar plugin for Colanode (`minCoreVersion: 0.6.0`) that scans `[ ]` and `[x]` checklist items across all Spaces the signed-in user can access.

## Features

- Aggregates open (`[ ]`) and completed (`[x]`) tasks across accessible Spaces or the active page.
- Zero runtime npm dependencies (pure Node.js 26 built-ins).
- Instant client-side status, Space, and keyword filtering plus one-click Markdown copy.
- Light/dark theme and `en` / `zh-TW` locale synchronization via `colanode:context`.
- Strictly read-only through `/plugin-api/v1/*` (`pages:read` scope only); never connects to PostgreSQL.

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8091` | HTTP listen port inside the container |
| `TASKS_MAX_PAGES` | `100` | Maximum accessible pages scanned per refresh |
| `TASKS_FETCH_CONCURRENCY` | `6` | Parallel `/plugin-api/v1/pages/:id` requests |
| `TASKS_REQUEST_TIMEOUT_MS` | `25000` | Per-request timeout in milliseconds |
