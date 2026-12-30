import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ColanodePluginClient } from './colanode-client.js';
import type { ExportHubConfig } from './config.js';
import {
  buildExportOverview,
  buildMarkdownExportZip,
  type ExportOptions,
} from './exporter.js';
import { buildPdfExport } from './pdf.js';
import { buildTransferExport, importTransferBundle } from './transfer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.join(__dirname, 'ui');

export const PLUGIN_MANIFEST = {
  id: 'export-hub',
  name: 'Export & Transfer Hub',
  version: '1.0.0',
  description:
    'Unified export and workspace transfer: Obsidian Markdown ZIP, multi-page CJK PDF (Typst), and lossless .colanode.json export/import.',
  icon: 'file-text',
  minCoreVersion: '0.6.0',
  scopes: ['pages:read', 'files:read', 'pages:write', 'files:write'],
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

const readJsonBody = async (
  req: http.IncomingMessage,
  maxBytes = 19 * 1024 * 1024
): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request payload exceeds maximum allowed size.');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
};

export interface ExportHubServer {
  server: http.Server;
  port: number;
  close: () => Promise<void>;
}

export const createExportHubServer = (
  config: ExportHubConfig,
  options?: { fetchFn?: typeof fetch }
): ExportHubServer => {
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

      const token = getHeader(req, 'x-colanode-plugin-token');
      const apiUrl = getHeader(req, 'x-colanode-api-url');

      if (url.pathname.startsWith('/api/')) {
        if (!token || !apiUrl) {
          sendJson(res, 401, {
            error: 'Missing Colanode plugin authentication headers.',
          });
          return;
        }
      }

      const makeClient = () =>
        new ColanodePluginClient({
          apiUrl: apiUrl!,
          token: token!,
          fetchFn: options?.fetchFn,
        });

      const withTimeout = async <T>(
        fn: (signal: AbortSignal) => Promise<T>
      ): Promise<T> => {
        const controller = new AbortController();
        const timer = setTimeout(
          () => controller.abort(),
          config.requestTimeoutMs
        );
        try {
          return await fn(controller.signal);
        } finally {
          clearTimeout(timer);
        }
      };

      if (method === 'GET' && url.pathname === '/api/overview') {
        const overview = await withTimeout((signal) =>
          buildExportOverview({
            client: makeClient(),
            maxPages: config.maxPages,
            signal,
          })
        );
        sendJson(res, 200, overview);
        return;
      }

      if (
        method === 'POST' &&
        (url.pathname === '/api/export/markdown' || url.pathname === '/api/export')
      ) {
        const rawBody = (await readJsonBody(req, 64 * 1024)) as Record<
          string,
          unknown
        >;
        const scope: ExportOptions['scope'] =
          rawBody.scope === 'page' || rawBody.scope === 'space'
            ? rawBody.scope
            : 'workspace';
        const result = await withTimeout((signal) =>
          buildMarkdownExportZip({
            client: makeClient(),
            options: {
              scope,
              spaceId:
                typeof rawBody.spaceId === 'string' && rawBody.spaceId.trim()
                  ? rawBody.spaceId.trim()
                  : undefined,
              pageId:
                typeof rawBody.pageId === 'string' && rawBody.pageId.trim()
                  ? rawBody.pageId.trim()
                  : undefined,
              includeAttachments: rawBody.includeAttachments !== false,
              includeFrontmatter: rawBody.includeFrontmatter !== false,
            },
            maxPages: config.maxPages,
            maxZipBytes: config.maxZipBytes,
            fetchConcurrency: config.fetchConcurrency,
            signal,
          })
        );

        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${result.filename}"`,
          'x-export-pages': String(result.exportedPages),
          'x-export-attachments': String(result.exportedAttachments),
          'x-export-skipped-attachments': String(result.skippedAttachments),
          'cache-control': 'no-store',
        });
        res.end(result.zipBuffer);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/export/pdf') {
        const rawBody = (await readJsonBody(req, 64 * 1024)) as Record<
          string,
          unknown
        >;
        const scope: 'workspace' | 'space' | 'page' =
          rawBody.scope === 'page' || rawBody.scope === 'space'
            ? rawBody.scope
            : 'workspace';
        const result = await withTimeout((signal) =>
          buildPdfExport({
            client: makeClient(),
            scope,
            spaceId:
              typeof rawBody.spaceId === 'string' && rawBody.spaceId.trim()
                ? rawBody.spaceId.trim()
                : undefined,
            pageId:
              typeof rawBody.pageId === 'string' && rawBody.pageId.trim()
                ? rawBody.pageId.trim()
                : undefined,
            includeImages: rawBody.includeImages !== false,
            includeToc: rawBody.includeToc !== false,
            maxPages: config.maxPages,
            fetchConcurrency: config.fetchConcurrency,
            signal,
          })
        );

        res.writeHead(200, {
          'content-type': 'application/pdf',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
          'x-export-pages': String(result.exportedPages),
          'x-export-attachments': String(result.embeddedImages),
          'cache-control': 'no-store',
        });
        res.end(result.pdfBuffer);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/export/transfer') {
        const rawBody = (await readJsonBody(req, 64 * 1024)) as Record<
          string,
          unknown
        >;
        const scope: 'workspace' | 'space' | 'page' =
          rawBody.scope === 'page' || rawBody.scope === 'space'
            ? rawBody.scope
            : 'workspace';
        const result = await withTimeout((signal) =>
          buildTransferExport({
            client: makeClient(),
            scope,
            spaceId:
              typeof rawBody.spaceId === 'string' && rawBody.spaceId.trim()
                ? rawBody.spaceId.trim()
                : undefined,
            pageId:
              typeof rawBody.pageId === 'string' && rawBody.pageId.trim()
                ? rawBody.pageId.trim()
                : undefined,
            includeAttachments: rawBody.includeAttachments !== false,
            maxPages: config.maxPages,
            fetchConcurrency: config.fetchConcurrency,
            signal,
          })
        );

        const payload = Buffer.from(JSON.stringify(result.bundle), 'utf-8');
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(result.filename)}`,
          'x-export-pages': String(result.bundle.nodes.length),
          'x-export-attachments': String(result.bundle.files.length),
          'x-export-skipped-attachments': String(result.skippedFiles),
          'cache-control': 'no-store',
        });
        res.end(payload);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/import/transfer') {
        const rawBody = (await readJsonBody(req, 19 * 1024 * 1024)) as {
          targetParentId?: string;
          bundle?: unknown;
        };
        if (
          !rawBody.targetParentId ||
          typeof rawBody.targetParentId !== 'string'
        ) {
          sendJson(res, 400, { error: 'targetParentId is required.' });
          return;
        }
        const imported = await withTimeout((signal) =>
          importTransferBundle({
            client: makeClient(),
            targetParentId: rawBody.targetParentId!.trim(),
            bundle: rawBody.bundle,
            signal,
          })
        );
        sendJson(res, 200, imported);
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
