# ColanodeVM Official Sidecar Plugins

Standalone sidecar plugins and catalog hub for [ColanodeVM](https://github.com/Lexaul/ColanodeVM) (`minCoreVersion: 0.6.0`).

Each plugin runs in its own isolated container, communicates strictly through Colanode's scoped `/plugin-api/v1/*` gateway, and has independent path-filtered CI/CD workflows.

## Official Plugins

| Plugin ID | Directory | Port | Required Scopes | Image | Description |
|---|---|---|---|---|---|
| `ai-assistant` | [`plugins/ai-assistant`](./plugins/ai-assistant) | `8090` | `pages:read`, `files:read` | `ghcr.io/lexaul/colanode-plugin-ai` | Read-only Q&A, workspace grounding, and image understanding via OpenAI-compatible LLM endpoints |
| `task-aggregator` | [`plugins/task-aggregator`](./plugins/task-aggregator) | `8091` | `pages:read` | `ghcr.io/lexaul/colanode-plugin-task-aggregator` | Cross-Space `[ ]` / `[x]` checklist aggregator with instant filtering, Markdown copy, and click-to-navigate |
| `export-hub` | [`plugins/export-hub`](./plugins/export-hub) | `8092` | `pages:read`, `files:read`, `pages:write`, `files:write` | `ghcr.io/lexaul/colanode-plugin-export-hub` | Unified Markdown ZIP, multi-page CJK Typst PDF, and lossless `.colanode.json` workspace export/import |

## Quick Start

### 1. Point ColanodeVM to the Plugin Catalog

In your Colanode `hosting/docker/config.json`:

```json
{
  "plugins": {
    "enabled": true,
    "internalApiUrl": "http://server:3000",
    "configDir": "/plugins/conf.d",
    "catalogUrl": "https://raw.githubusercontent.com/Lexaul/ColanodeVM-plugin/main/catalog.json"
  }
}
```

### 2. Enable Any Plugin via Drop-in Config + Compose

1. Copy the desired plugin's `conf.d.example.json` into your Colanode `hosting/docker/plugins/conf.d/<plugin-id>.json`.
2. Copy its `compose.yaml` into `hosting/docker/plugins/compose/<plugin-id>.yaml` and start the container on `colanode_network`:

```bash
docker compose -f docker-compose.yaml -f plugins/compose/export-hub.yaml --profile export up -d
```

3. Open **Workspace Settings -> Plugins** in Colanode, click **Refresh**, and enable the plugin for your workspace.
