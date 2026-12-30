import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTaskPluginServer, type TaskPluginServer } from '../src/server.js';

describe('Task Aggregator HTTP server', () => {
  let mockApi: http.Server;
  let mockApiUrl = '';
  let plugin: TaskPluginServer | null = null;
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
            spaces: [
              { id: 'sp1', name: 'Home', createdAt: '2026-01-01T00:00:00.000Z' },
              { id: 'sp2', name: 'Empty Space', createdAt: '2026-01-01T00:00:00.000Z' },
            ],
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
                id: 'page-1',
                title: 'Daily Plan',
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

      if (url.pathname === '/plugin-api/v1/pages/page-1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'page-1',
            title: 'Daily Plan',
            spaceId: 'sp1',
            spaceName: 'Home',
            parentId: 'sp1',
            text: '[ ] Verify backups\n[x] Review PR',
            childPageIds: [],
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-02T00:00:00.000Z',
          })
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockApi.listen(0, '127.0.0.1', resolve));
    const apiAddr = mockApi.address();
    mockApiUrl = `http://127.0.0.1:${typeof apiAddr === 'object' && apiAddr ? apiAddr.port : 0}/plugin-api/v1`;

    plugin = createTaskPluginServer({
      port: 8091,
      maxPages: 100,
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
    expect(manifest.id).toBe('task-aggregator');
    expect(manifest.scopes).toEqual(['pages:read']);

    const health = await (await fetch(`${pluginUrl}/health`)).json();
    expect(health.status).toBe('ok');

    const panelRes = await fetch(`${pluginUrl}/panel`, {
      headers: { 'x-colanode-locale': 'zh-TW' },
    });
    expect(panelRes.status).toBe(200);
    expect(await panelRes.text()).toContain('content="zh-TW"');

    expect((await fetch(`${pluginUrl}/panel.css`)).status).toBe(200);
    expect((await fetch(`${pluginUrl}/panel.js`)).status).toBe(200);
  });

  it('rejects unauthenticated /api/tasks requests with 401', async () => {
    const res = await fetch(`${pluginUrl}/api/tasks`);
    expect(res.status).toBe(401);
  });

  it('returns aggregated tasks from mock Colanode Plugin API', async () => {
    const res = await fetch(`${pluginUrl}/api/tasks?scope=workspace`, {
      headers: {
        'x-colanode-plugin-token': 'cnp_valid',
        'x-colanode-api-url': mockApiUrl,
      },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stats: { total: number; open: number; completed: number };
      spaces: Array<{ name: string }>;
      tasks: Array<{ text: string; checked: boolean }>;
    };
    expect(body.stats).toEqual({ total: 2, open: 1, completed: 1 });
    expect(body.spaces.map((s) => s.name)).toContain('Empty Space');
    expect(body.tasks[0]).toMatchObject({ text: 'Verify backups', checked: false });
  });
});
