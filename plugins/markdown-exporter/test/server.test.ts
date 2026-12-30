import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createExporterPluginServer,
  type ExporterPluginServer,
} from '../src/server.js';

describe('Markdown Exporter HTTP server', () => {
  let mockApi: http.Server;
  let mockApiUrl = '';
  let plugin: ExporterPluginServer | null = null;
  let pluginUrl = '';

  beforeAll(async () => {
    mockApi = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.headers['x-colanode-plugin-token'] !== 'cnp_valid') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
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
                title: 'FAQ',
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
            title: 'FAQ',
            spaceId: 'sp1',
            spaceName: 'Home',
            parentId: 'sp1',
            text: 'Frequently asked questions.',
            childPageIds: [],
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

    plugin = createExporterPluginServer({
      port: 8092,
      maxPages: 100,
      maxZipBytes: 10 * 1024 * 1024,
      fetchConcurrency: 4,
      requestTimeoutMs: 10000,
    });
    await new Promise<void>((resolve) => plugin!.server.listen(0, '127.0.0.1', resolve));
    const pluginAddr = plugin.server.address();
    pluginUrl = `http://127.0.0.1:${typeof pluginAddr === 'object' && pluginAddr ? pluginAddr.port : 0}`;
  });

  afterAll(async () => {
    if (plugin) {
      await plugin.close();
    }
    await new Promise<void>((resolve) => mockApi.close(() => resolve()));
  });

  it('serves manifest, health, and panel assets', async () => {
    const manifest = await (await fetch(`${pluginUrl}/manifest.json`)).json();
    expect(manifest.id).toBe('markdown-exporter');
    expect(manifest.scopes).toEqual(['pages:read', 'files:read']);
    expect((await fetch(`${pluginUrl}/health`)).status).toBe(200);
    expect((await fetch(`${pluginUrl}/panel`)).status).toBe(200);
    expect((await fetch(`${pluginUrl}/panel.css`)).status).toBe(200);
    expect((await fetch(`${pluginUrl}/panel.js`)).status).toBe(200);
  });

  it('returns 401 without plugin headers and returns ZIP on POST /api/export', async () => {
    expect((await fetch(`${pluginUrl}/api/overview`)).status).toBe(401);

    const overviewRes = await fetch(`${pluginUrl}/api/overview`, {
      headers: {
        'x-colanode-plugin-token': 'cnp_valid',
        'x-colanode-api-url': mockApiUrl,
      },
    });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as { totalPages: number };
    expect(overview.totalPages).toBe(1);

    const exportRes = await fetch(`${pluginUrl}/api/export`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-colanode-plugin-token': 'cnp_valid',
        'x-colanode-api-url': mockApiUrl,
      },
      body: JSON.stringify({ scope: 'workspace', includeAttachments: true }),
    });
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-type')).toBe('application/zip');
    expect(exportRes.headers.get('x-export-pages')).toBe('1');
    const buf = Buffer.from(await exportRes.arrayBuffer());
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
  });
});
