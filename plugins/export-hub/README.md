# Colanode Export & Transfer Hub Plugin

Unified sidecar plugin for Colanode (`minCoreVersion: 0.6.0`) combining three data portability workflows in a single panel:

1. **Obsidian / GFM Markdown ZIP (`.zip`)**: Batch-export all accessible Spaces, a single Space, or the active page with optional YAML frontmatter and bundled attachments (pure Node.js `node:zlib`, UTF-8 filenames).
2. **Multi-Page CJK PDF (`.pdf`)**: Compiles single or multi-page notes into an A4 PDF with Table of Contents, task checkboxes, embedded PNG/JPEG images, and Traditional/Simplified Chinese typography via Alpine's native `typst` + `font-noto-cjk`.
3. **Lossless Workspace Transfer (`.colanode.json`)**: Export and import full page trees, raw rich-text blocks, and attachments across workspaces using Colanode's controlled write scopes (`pages:write`, `files:write`).

## Required Scopes

- `pages:read`, `files:read`: Required for all Export modes.
- `pages:write`, `files:write`: Required for `.colanode.json` Import (explicitly opt-in via `conf.d/export-hub.json`).
