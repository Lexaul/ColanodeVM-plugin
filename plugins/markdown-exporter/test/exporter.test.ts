import { describe, expect, it } from 'vitest';

import { ColanodePluginClient } from '../src/colanode-client.js';
import {
  buildMarkdownExportZip,
  normalizeMarkdownBody,
  sanitizeFilename,
} from '../src/exporter.js';

describe('exporter helpers', () => {
  it('sanitizes unsafe path characters and preserves CJK names', () => {
    expect(sanitizeFilename('0108/0109:小琉球?')).toBe('0108_0109_小琉球_');
    expect(sanitizeFilename('   ...   ', 'Fallback')).toBe('Fallback');
  });

  it('normalizes checkbox lines to GFM task list syntax', () => {
    const out = normalizeMarkdownBody('[ ] Buy milk\n[x] Done\nPlain line');
    expect(out).toBe('- [ ] Buy milk\n- [x] Done\nPlain line');
  });
});

describe('buildMarkdownExportZip', () => {
  it('exports Markdown pages with frontmatter and attachments into a ZIP buffer', async () => {
    const pngStub = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/plugin-api/v1/spaces') {
        return Response.json({
          spaces: [{ id: 'sp1', name: 'Home', createdAt: '2026-01-01T00:00:00.000Z' }],
        });
      }
      if (url.pathname === '/plugin-api/v1/pages') {
        return Response.json({
          pages: [
            {
              id: 'p1',
              title: 'Router Setup',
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
      if (url.pathname === '/plugin-api/v1/pages/p1') {
        return Response.json({
          id: 'p1',
          title: 'Router Setup',
          spaceId: 'sp1',
          spaceName: 'Home',
          parentId: 'sp1',
          text: '[ ] Enable VLAN\nRouter IP notes',
          childPageIds: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        });
      }
      if (url.pathname === '/plugin-api/v1/pages/p1/files') {
        return Response.json({
          files: [
            {
              id: 'f1',
              name: 'diagram.png',
              subtype: 'image',
              mimeType: 'image/png',
              size: pngStub.length,
            },
          ],
        });
      }
      if (url.pathname === '/plugin-api/v1/files/f1/content') {
        return new Response(pngStub, {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const client = new ColanodePluginClient({
      apiUrl: 'http://server:3000/plugin-api/v1',
      token: 'cnp_valid',
      fetchFn: mockFetch,
    });

    const res = await buildMarkdownExportZip({
      client,
      options: {
        scope: 'workspace',
        includeAttachments: true,
        includeFrontmatter: true,
      },
      maxPages: 50,
      maxZipBytes: 1024 * 1024,
      fetchConcurrency: 3,
    });

    expect(res.exportedPages).toBe(1);
    expect(res.exportedAttachments).toBe(1);
    expect(res.skippedAttachments).toBe(0);
    expect(res.zipBuffer.readUInt32LE(0)).toBe(0x04034b50);
    expect(res.zipBuffer.toString('utf-8')).toContain('Home/Router Setup.md');
    expect(res.zipBuffer.toString('utf-8')).toContain('Home/assets/Router Setup/diagram.png');
  });
});
