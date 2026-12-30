import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ColanodePluginClient } from './colanode-client.js';
import type { TaskPluginConfig } from './config.js';
import { aggregateWorkspaceTasks } from './tasks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, 'ui');

export const PLUGIN_MANIFEST = {
  id: 'task-aggregator',
  name: 'Task Aggregator',
  version: '1.0.0',
  description:
    'Aggregate and filter [ ] / [x] checklist tasks across all accessible Spaces.',
  icon: 'zap',
  minCoreVersion: '0.6.0',
  scopes: ['pages:read'],
  ui: {
    slot: 'sidebar',
    panelPath: '/panel',
    sandbox: 'allow-scripts allow-forms allow-downloads',
  },
  healthPath: '/health',
} as const;

const escapeHtmlAttr = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const sendJson = (
  res: http.ServerResponse,
  status: number,
  body: unknown
): void => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
};

const getHeader = (
  req: http.IncomingMessage,
  name: string
): string | undefined => {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) {
    return val[0]?.trim() || undefined;
  }
  return typeof val === 'string' && val.trim().length > 0
    ? val.trim()
    : undefined;
};

export interface TaskPluginServer {
  server: http.Server;
  port: number;
  close: () => Promise<void>;
}

export const createTaskPluginServer = (
  config: TaskPluginConfig,
  options?: { fetchFn?: typeof fetch }
): TaskPluginServer => {
  const panelHtmlTemplate = fs.readFileSync(
    path.join(UI_DIR, 'panel.html'),
    'utf-8'
  );
  const panelCss = fs.readFileSync(path.join(UI_DIR, 'panel.css'), 'utf-8');
  const panelJs = fs.readFileSync(path.join(UI_DIR, 'panel.js'), 'utf-8');

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const method = (req.method ?? 'GET').toUpperCase();

      if (method === 'GET' && url.pathname === '/manifest.json') {
        sendJson(res, 200, PLUGIN_MANIFEST);
        return;
      }

      if (method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, {
          status: 'ok',
          plugin: PLUGIN_MANIFEST.id,
          version: PLUGIN_MANIFEST.version,
        });
        return;
      }

      if (method === 'GET' && (url.pathname === '/panel' || url.pathname === '/')) {
        const locale = getHeader(req, 'x-colanode-locale') ?? 'en';
        const activeNodeId = getHeader(req, 'x-colanode-active-node-id') ?? '';
        const html = panelHtmlTemplate
          .replaceAll('__LOCALE__', escapeHtmlAttr(locale))
          .replaceAll('__ACTIVE_NODE_ID__', escapeHtmlAttr(activeNodeId));
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (method === 'GET' && url.pathname === '/panel.css') {
        res.writeHead(200, {
          'content-type': 'text/css; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(panelCss);
        return;
      }

      if (method === 'GET' && url.pathname === '/panel.js') {
        res.writeHead(200, {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(panelJs);
        return;
      }

      if (method === 'GET' && url.pathname === '/api/tasks') {
        const token = getHeader(req, 'x-colanode-plugin-token');
        const apiUrl = getHeader(req, 'x-colanode-api-url');
        if (!token || !apiUrl) {
          sendJson(res, 401, {
            error: 'Missing Colanode plugin authentication headers.',
          });
          return;
        }

        const rawScope = url.searchParams.get('scope');
        const scope = rawScope === 'page' ? 'page' : 'workspace';
        const pageId = url.searchParams.get('pageId')?.trim() || undefined;
        const spaceId = url.searchParams.get('spaceId')?.trim() || undefined;

        const client = new ColanodePluginClient({
          apiUrl,
          token,
          fetchFn: options?.fetchFn,
        });

        const controller = new AbortController();
        const timer = setTimeout(
          () => controller.abort(),
          config.requestTimeoutMs
        );
        try {
          const result = await aggregateWorkspaceTasks({
            client,
            scope,
            pageId,
            spaceId,
            maxPages: config.maxPages,
            fetchConcurrency: config.fetchConcurrency,
            signal: controller.signal,
          });
          sendJson(res, 200, result);
        } finally {
          clearTimeout(timer);
        }
        return;
      }

      sendJson(res, 404, { error: 'Not found.' });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Internal plugin error.';
      sendJson(res, 500, { error: message });
    }
  });

  return {
    server,
    port: config.port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
};
