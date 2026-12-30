import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ColanodePluginClient } from './colanode-client.js';
import type { ExporterPluginConfig } from './config.js';
import {
  buildExportOverview,
  buildMarkdownExportZip,
  type ExportOptions,
} from './exporter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, 'ui');

export const PLUGIN_MANIFEST = {
  id: 'markdown-exporter',
  name: 'Markdown Exporter',
  version: '1.0.0',
  description:
    'Batch-export accessible Spaces or pages into an Obsidian-ready Markdown + attachments ZIP.',
  icon: 'file-text',
  minCoreVersion: '0.6.0',
  scopes: ['pages:read', 'files:read'],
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
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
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

const readJsonBody = async (req: http.IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64 * 1024) {
      throw new Error('Request body too large.');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
};

export interface ExporterPluginServer {
  server: http.Server;
  port: number;
  close: () => Promise<void>;
}

export const createExporterPluginServer = (
  config: ExporterPluginConfig,
  options?: { fetchFn?: typeof fetch }
): ExporterPluginServer => {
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

      if (method === 'GET' && url.pathname === '/api/overview') {
        const token = getHeader(req, 'x-colanode-plugin-token');
        const apiUrl = getHeader(req, 'x-colanode-api-url');
        if (!token || !apiUrl) {
          sendJson(res, 401, {
            error: 'Missing Colanode plugin authentication headers.',
          });
          return;
        }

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
          const overview = await buildExportOverview({
            client,
            maxPages: config.maxPages,
            signal: controller.signal,
          });
          sendJson(res, 200, overview);
        } finally {
          clearTimeout(timer);
        }
        return;
      }

      if (method === 'POST' && url.pathname === '/api/export') {
        const token = getHeader(req, 'x-colanode-plugin-token');
        const apiUrl = getHeader(req, 'x-colanode-api-url');
        if (!token || !apiUrl) {
          sendJson(res, 401, {
            error: 'Missing Colanode plugin authentication headers.',
          });
          return;
        }

        const rawBody = (await readJsonBody(req)) as Record<string, unknown>;
        const rawScope = rawBody.scope;
        const scope: ExportOptions['scope'] =
          rawScope === 'page' || rawScope === 'space' ? rawScope : 'workspace';
        const spaceId =
          typeof rawBody.spaceId === 'string' && rawBody.spaceId.trim().length > 0
            ? rawBody.spaceId.trim()
            : undefined;
        const pageId =
          typeof rawBody.pageId === 'string' && rawBody.pageId.trim().length > 0
            ? rawBody.pageId.trim()
            : undefined;
        const includeAttachments = rawBody.includeAttachments !== false;
        const includeFrontmatter = rawBody.includeFrontmatter !== false;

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
          const result = await buildMarkdownExportZip({
            client,
            options: {
              scope,
              spaceId,
              pageId,
              includeAttachments,
              includeFrontmatter,
            },
            maxPages: config.maxPages,
            maxZipBytes: config.maxZipBytes,
            fetchConcurrency: config.fetchConcurrency,
            signal: controller.signal,
          });

          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="${result.filename}"`,
            'x-export-pages': String(result.exportedPages),
            'x-export-attachments': String(result.exportedAttachments),
            'x-export-skipped-attachments': String(result.skippedAttachments),
            'cache-control': 'no-store',
          });
          res.end(result.zipBuffer);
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
