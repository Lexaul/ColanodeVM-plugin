# Colanode Bulk Markdown Exporter Plugin

Read-only sidecar plugin for Colanode (`minCoreVersion: 0.6.0`) that batch-exports accessible Spaces or pages into an Obsidian-friendly Markdown + attachments `.zip` archive.

## Features

- Export all accessible Spaces, a single Space, or only the active page.
- Generates UTF-8 standard `.zip` archives with zero runtime npm dependencies (pure Node.js `node:zlib` DEFLATE/STORE).
- Optional YAML frontmatter (`title`, `space`, `nodeId`, `createdAt`, `updatedAt`) and GFM task checkboxes (`- [ ]` / `- [x]`).
- Optional attachment bundling (`assets/<page>/...`) with automatic size cap (16 MB default, staying safely under the 20 MB Ingress proxy limit).
- Strictly read-only through `/plugin-api/v1/*` (`pages:read`, `files:read`).

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8092` | HTTP listen port inside the container |
| `EXPORT_MAX_PAGES` | `200` | Maximum pages included in one export |
| `EXPORT_MAX_ZIP_BYTES` | `16777216` | Total uncompressed/zip byte budget (16 MB) |
| `EXPORT_FETCH_CONCURRENCY` | `5` | Parallel page/attachment fetches |
| `EXPORT_REQUEST_TIMEOUT_MS` | `45000` | Export timeout in milliseconds |
