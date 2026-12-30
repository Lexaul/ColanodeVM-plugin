import { describe, expect, it } from 'vitest';

import { ColanodePluginClient } from '../src/colanode-client.js';
import {
  buildTransferExport,
  importTransferBundle,
  validateTransferBundle,
} from '../src/transfer.js';

describe('lossless transfer export & import', () => {
  it('exports raw blocks + attachments and imports with remapped IDs', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const createdPages: Array<Record<string, unknown>> = [];
    const uploadedFiles: Array<Record<string, unknown>> = [];
    const createdDocs: Array<{ pageId: string; content: unknown }> = [];
    let seq = 1;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const method = (init?.method ?? 'GET').toUpperCase();

      if (method === 'GET' && url.pathname === '/plugin-api/v1/context') {
        return Response.json({
          workspaceId: 'ws-src',
          userId: 'u1',
          userRole: 'owner',
          pluginId: 'export-hub',
          scopes: ['pages:read', 'files:read', 'pages:write', 'files:write'],
          locale: 'zh-TW',
        });
      }
      if (method === 'GET' && url.pathname === '/plugin-api/v1/spaces') {
        return Response.json({
          spaces: [{ id: 'sp1', name: 'Home', createdAt: '2026-01-01T00:00:00.000Z' }],
        });
      }
      if (method === 'GET' && url.pathname === '/plugin-api/v1/pages') {
        return Response.json({
          pages: [
            {
              id: 'old-p1',
              title: 'Root Note',
              spaceId: 'sp1',
              spaceName: 'Home',
              parentId: 'sp1',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
          nextCursor: null,
        });
      }
      if (method === 'GET' && url.pathname === '/plugin-api/v1/pages/old-p1') {
        return Response.json({
          id: 'old-p1',
          title: 'Root Note',
          spaceId: 'sp1',
          spaceName: 'Home',
          parentId: 'sp1',
          avatar: null,
          text: '[ ] Check firewall',
          childPageIds: [],
          content: {
            type: 'rich_text',
            blocks: {
              'old-b1': {
                id: 'old-b1',
                type: 'taskItem',
                parentId: 'old-p1',
                index: 'a0',
                attrs: { checked: false },
                content: [{ type: 'text', text: 'Check firewall' }],
              },
              'old-f1': {
                id: 'old-f1',
                type: 'file',
                parentId: 'old-p1',
                index: 'a1',
                attrs: { id: 'old-f1' },
              },
            },
          },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        });
      }
      if (method === 'GET' && url.pathname === '/plugin-api/v1/pages/old-p1/files') {
        return Response.json({
          files: [
            {
              id: 'old-f1',
              name: 'chart.png',
              originalName: 'chart.png',
              subtype: 'image',
              mimeType: 'image/png',
              extension: '.png',
              size: pngBytes.length,
            },
          ],
        });
      }
      if (method === 'GET' && url.pathname === '/plugin-api/v1/files/old-f1/content') {
        return new Response(pngBytes, { status: 200 });
      }
      if (method === 'POST' && url.pathname === '/plugin-api/v1/pages') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const id = `new-p${seq++}`;
        createdPages.push({ id, ...body });
        return Response.json(
          {
            id,
            type: body.type ?? 'page',
            title: body.title,
            spaceId: 'sp-dst',
            spaceName: 'Target',
            parentId: body.parentId,
            createdAt: '2026-01-03T00:00:00.000Z',
          },
          { status: 201 }
        );
      }
      if (method === 'POST' && url.pathname === '/plugin-api/v1/files') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const id = `new-f${seq++}`;
        uploadedFiles.push({ id, ...body });
        return Response.json(
          {
            id,
            name: body.name,
            originalName: body.originalName,
            parentId: body.parentId,
            spaceId: 'sp-dst',
            mimeType: body.mimeType,
            subtype: body.subtype,
            extension: body.extension,
            size: pngBytes.length,
            status: 1,
          },
          { status: 201 }
        );
      }
      if (method === 'POST' && url.pathname.endsWith('/document')) {
        const pageId = url.pathname.split('/')[4]!;
        const body = JSON.parse(String(init?.body)) as { content: unknown };
        createdDocs.push({ pageId, content: body.content });
        return Response.json({ ok: true }, { status: 201 });
      }
      return new Response('Not found', { status: 404 });
    };

    const client = new ColanodePluginClient({
      apiUrl: 'http://server:3000/plugin-api/v1',
      token: 'cnp_valid',
      fetchFn: mockFetch,
    });

    const exported = await buildTransferExport({
      client,
      scope: 'workspace',
      includeAttachments: true,
      maxPages: 50,
      fetchConcurrency: 3,
    });

    expect(exported.bundle.format).toBe('colanode-transfer');
    expect(exported.bundle.nodes).toHaveLength(1);
    expect(exported.bundle.documents).toHaveLength(1);
    expect(exported.bundle.files).toHaveLength(1);

    const imported = await importTransferBundle({
      client,
      targetParentId: 'sp-dst',
      bundle: exported.bundle,
    });

    expect(imported.importedNodes).toBe(1);
    expect(imported.importedFiles).toBe(1);
    expect(imported.rootNodeId).toBe('new-p1');
    expect(createdDocs).toHaveLength(1);

    const blocks = (createdDocs[0]!.content as { blocks: Record<string, { id: string; parentId: string; type: string; attrs?: { id?: string } }> }).blocks;
    const fileBlock = Object.values(blocks).find((b) => b.type === 'file');
    expect(fileBlock?.id).toBe('new-f2');
    expect(fileBlock?.attrs?.id).toBe('new-f2');
    expect(fileBlock?.parentId).toBe('new-p1');
  });

  it('rejects invalid transfer hierarchy', () => {
    expect(() =>
      validateTransferBundle({
        format: 'colanode-transfer',
        version: 1,
        nodes: [{ id: 'child', parentId: 'missing-parent', type: 'page', name: 'Bad' }],
      })
    ).toThrow(/hierarchy/i);
  });
});
