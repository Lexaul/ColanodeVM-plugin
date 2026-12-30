# ColanodeVM Official Sidecar Plugins

Standalone sidecar plugins and catalog hub for [ColanodeVM](https://github.com/Lexaul/ColanodeVM) (`minCoreVersion: 0.6.0`).

Each plugin runs in its own isolated container, communicates strictly through Colanode's read-only `/plugin-api/v1/*` gateway using short-lived scoped tokens, and has independent path-filtered CI/CD workflows.

## Official Plugins

| Plugin ID | Directory | Port | Required Scopes | Image | Description |
|---|---|---|---|---|---|
| `ai-assistant` | [`plugins/ai-assistant`](./plugins/ai-assistant) | `8090` | `pages:read`, `files:read` | `ghcr.io/lexaul/colanode-plugin-ai` | Read-only Q&A, workspace grounding, and image understanding via OpenAI-compatible LLM endpoints |
| `task-aggregator` | [`plugins/task-aggregator`](./plugins/task-aggregator) | `8091` | `pages:read` | `ghcr.io/lexaul/colanode-plugin-task-aggregator` | Cross-Space `[ ]` / `[x]` checklist aggregator with instant filtering and Markdown copy |
| `markdown-exporter` | [`plugins/markdown-exporter`](./plugins/markdown-exporter) | `8092` | `pages:read`, `files:read` | `ghcr.io/lexaul/colanode-plugin-markdown-exporter` | Batch-export Spaces or pages as UTF-8 `.zip` archives with YAML frontmatter and attachments |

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
docker compose -f docker-compose.yaml -f plugins/compose/task-aggregator.yaml --profile tasks up -d
```

3. Open **Workspace Settings -> Plugins** in Colanode, click **Refresh**, and enable the plugin for your workspace.

## Independent CI/CD

Every plugin has its own path-filtered GitHub Actions workflow under `.github/workflows/`:

- Modifying `plugins/task-aggregator/**` runs only Task Aggregator's unit tests and image build.
- Tagging `<plugin-id>-v<semver>` (for example `task-aggregator-v1.0.0`) publishes a versioned multi-arch GHCR image without triggering ColanodeVM core builds.
