import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { escapeTypst } from '../src/pdf.js';
import {
  createExportHubServer,
  type ExportHubServer,
} from '../src/server.js';

describe('Export & Transfer Hub HTTP server', () => {
  let mockApi: http.Server;
  let mockApiUrl = '';
  let plugin: ExportHubServer | null = null;
  let pluginUrl = '';

  beforeAll(async () => {
    mockApi = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.headers['x-colanode-plugin-token'] !== 'cnp_valid') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      if (url.pathname === '/plugin-api/v1/context') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            workspaceId: 'ws1',
            userId: 'u1',
            userRole: 'owner',
            pluginId: 'export-hub',
            scopes: ['pages:read', 'files:read', 'pages:write', 'files:write'],
            locale: 'zh-TW',
          })
        );
        return;
      }
      if (url.pathname === '/plugin-api/v1/spaces') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            spaces: [{ id: 'sp1', name: 'Home', createdAt: '2026-01-01T00:00:00.000Z' }],
          })
        );
        return;
      }
      if (url.pathname === '/plugin-api/v1/pages') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            pages: [
              {
                id: 'p1',
                title: '0108-0109小琉球',
                spaceId: 'sp1',
                spaceName: 'Home',
                parentId: 'sp1',
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-02T00:00:00.000Z',
              },
            ],
            nextCursor: null,
          })
        );
        return;
      }
      if (url.pathname === '/plugin-api/v1/pages/p1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'p1',
            title: '0108-0109小琉球',
            spaceId: 'sp1',
            spaceName: 'Home',
            parentId: 'sp1',
            text: '[ ] 訂船票\n[x] 訂民宿\n小琉球兩天一夜行程表',
            childPageIds: [],
            content: {
              type: 'rich_text',
              blocks: {
                b1: {
                  id: 'b1',
                  type: 'paragraph',
                  parentId: 'p1',
                  index: 'a0',
                  content: [{ type: 'text', text: '小琉球兩天一夜行程表' }],
                },
              },
            },
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
          })
        );
        return;
      }
      if (url.pathname === '/plugin-api/v1/pages/p1/files') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ files: [] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockApi.listen(0, '127.0.0.1', resolve));
    const apiAddr = mockApi.address();
    mockApiUrl = `http://127.0.0.1:${typeof apiAddr === 'object' && apiAddr ? apiAddr.port : 0}/plugin-api/v1`;

    plugin = createExportHubServer({
      port: 8092,
      maxPages: 100,
      maxZipBytes: 10 * 1024 * 1024,
      fetchConcurrency: 4,
      requestTimeoutMs: 30000,
    });
    await new Promise<void>((resolve) => plugin!.server.listen(0, '127.0.0.1', resolve));
    const pluginAddr = plugin.server.address();
    pluginUrl = `http://127.0.0.1:${typeof pluginAddr === 'object' && pluginAddr ? pluginAddr.port : 0}`;
  });

  afterAll(async () => {
    if (plugin) await plugin.close();
    await new Promise<void>((resolve) => mockApi.close(() => resolve()));
  });

  it('escapes Typst control syntax safely', () => {
    expect(escapeTypst('#import "@preview/evil" $100')).toContain('\\#import');
    expect(escapeTypst('#import "@preview/evil" $100')).toContain('\\$100');
  });

  it('serves manifest, health, panel, Markdown ZIP, and .colanode.json transfer', async () => {
    const manifest = await (await fetch(`${pluginUrl}/manifest.json`)).json();
    expect(manifest.id).toBe('export-hub');
    expect(manifest.scopes).toEqual(['pages:read', 'files:read', 'pages:write', 'files:write']);
    expect((await fetch(`${pluginUrl}/health`)).status).toBe(200);
    expect((await fetch(`${pluginUrl}/panel`)).status).toBe(200);
    expect((await fetch(`${pluginUrl}/api/overview`)).status).toBe(401);

    const hdrs = {
      'content-type': 'application/json',
      'x-colanode-plugin-token': 'cnp_valid',
      'x-colanode-api-url': mockApiUrl,
    };

    const mdRes = await fetch(`${pluginUrl}/api/export/markdown`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ scope: 'workspace' }),
    });
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toBe('application/zip');
    expect(Buffer.from(await mdRes.arrayBuffer()).readUInt32LE(0)).toBe(0x04034b50);

    const trRes = await fetch(`${pluginUrl}/api/export/transfer`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ scope: 'workspace' }),
    });
    expect(trRes.status).toBe(200);
    const trJson = (await trRes.json()) as { format: string; nodes: unknown[] };
    expect(trJson.format).toBe('colanode-transfer');
    expect(trJson.nodes).toHaveLength(1);
  });

  it('compiles real CJK PDF via Typst when typst binary is installed', async () => {
    const hdrs = {
      'content-type': 'application/json',
      'x-colanode-plugin-token': 'cnp_valid',
      'x-colanode-api-url': mockApiUrl,
    };
    const pdfRes = await fetch(`${pluginUrl}/api/export/pdf`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ scope: 'workspace', includeToc: false }),
    });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuf.byteLength).toBeGreaterThan(1000);
  });
});
