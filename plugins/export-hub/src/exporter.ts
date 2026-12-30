import type {
  ColanodePluginClient,
  PluginFileSummary,
  PluginPageDetail,
  PluginPageSummary,
  PluginSpaceSummary,
} from './colanode-client.js';
import { createZipBuffer, type ZipEntryInput } from './zip.js';

export interface SpaceOverview {
  id: string;
  name: string;
  pageCount: number;
}

export interface ExportOverviewResult {
  totalPages: number;
  canWrite: boolean;
  spaces: SpaceOverview[];
}

export interface ExportOptions {
  scope: 'workspace' | 'space' | 'page';
  spaceId?: string;
  pageId?: string;
  includeAttachments: boolean;
  includeFrontmatter: boolean;
}

export interface ExportBuildResult {
  zipBuffer: Buffer;
  filename: string;
  exportedPages: number;
  exportedAttachments: number;
  skippedAttachments: number;
}

export const sanitizeFilename = (raw: string, fallback = 'Untitled'): string => {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim();

  if (cleaned.length === 0) {
    return fallback;
  }
  return cleaned.slice(0, 80);
};

export const normalizeMarkdownBody = (text: string): string => {
  if (!text) {
    return '';
  }
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = /^(\s*)\[([ xX])\]\s+(.*)$/.exec(line);
      if (m) {
        const indent = m[1] ?? '';
        const mark = m[2]?.toLowerCase() === 'x' ? 'x' : ' ';
        const body = m[3] ?? '';
        return `${indent}- [${mark}] ${body}`;
      }
      return line;
    })
    .join('\n')
    .trim();
};

const allocateUniquePath = (
  used: Set<string>,
  dir: string,
  baseName: string,
  ext: string
): string => {
  const prefix = dir ? `${dir}/` : '';
  let candidate = `${prefix}${baseName}${ext}`;
  let index = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${prefix}${baseName} (${index})${ext}`;
    index += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
};

const splitExtension = (filename: string): { stem: string; ext: string } => {
  const clean = sanitizeFilename(filename, 'attachment');
  const dot = clean.lastIndexOf('.');
  if (dot > 0 && dot < clean.length - 1 && clean.length - dot <= 10) {
    return { stem: clean.slice(0, dot), ext: clean.slice(dot) };
  }
  return { stem: clean, ext: '' };
};

export const runWithConcurrency = async <T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx]!);
    }
  });

  await Promise.all(runners);
  return results;
};

export const collectScopedPages = async (input: {
  client: ColanodePluginClient;
  scope: 'workspace' | 'space' | 'page';
  spaceId?: string;
  pageId?: string;
  includeRawBlocks?: boolean;
  maxPages: number;
  fetchConcurrency: number;
  signal?: AbortSignal;
}): Promise<{ pages: PluginPageDetail[]; spaceNameMap: Map<string, string> }> => {
  const spaceNameMap = new Map<string, string>();

  if (input.scope === 'page' && input.pageId) {
    const root = await input.client.getPage(input.pageId, {
      includeRawBlocks: input.includeRawBlocks,
      signal: input.signal,
    });
    if (!root) {
      return { pages: [], spaceNameMap };
    }
    spaceNameMap.set(root.spaceId, root.spaceName?.trim() || 'Untitled Space');

    // Also include descendant subpages in BFS order
    const collected: PluginPageDetail[] = [root];
    const seen = new Set<string>([root.id]);
    const queue = [...root.childPageIds];

    while (queue.length > 0 && collected.length < input.maxPages) {
      const nextId = queue.shift()!;
      if (seen.has(nextId)) continue;
      seen.add(nextId);
      const child = await input.client
        .getPage(nextId, {
          includeRawBlocks: input.includeRawBlocks,
          signal: input.signal,
        })
        .catch(() => null);
      if (child) {
        collected.push(child);
        for (const sub of child.childPageIds) {
          if (!seen.has(sub)) queue.push(sub);
        }
      }
    }

    return { pages: collected, spaceNameMap };
  }

  const [spaces, summaries] = await Promise.all([
    input.client
      .listAccessibleSpaces(input.signal)
      .catch(() => [] as PluginSpaceSummary[]),
    input.client.listAccessiblePages({
      maxPages: input.maxPages,
      spaceId: input.scope === 'space' ? input.spaceId : undefined,
      signal: input.signal,
    }),
  ]);

  for (const sp of spaces) {
    spaceNameMap.set(sp.id, sp.name.trim() || 'Untitled Space');
  }
  for (const p of summaries) {
    if (!spaceNameMap.has(p.spaceId)) {
      spaceNameMap.set(p.spaceId, p.spaceName?.trim() || 'Untitled Space');
    }
  }

  const selectedSummaries: PluginPageSummary[] =
    input.scope === 'space' && input.spaceId
      ? summaries.filter((p) => p.spaceId === input.spaceId)
      : summaries;

  const fetched = await runWithConcurrency(
    selectedSummaries,
    input.fetchConcurrency,
    async (summary) => {
      try {
        return await input.client.getPage(summary.id, {
          includeRawBlocks: input.includeRawBlocks,
          signal: input.signal,
        });
      } catch {
        return null;
      }
    }
  );

  return {
    pages: fetched.filter((d): d is PluginPageDetail => d !== null),
    spaceNameMap,
  };
};

export const buildExportOverview = async (input: {
  client: ColanodePluginClient;
  maxPages: number;
  signal?: AbortSignal;
}): Promise<ExportOverviewResult> => {
  const [ctx, spaces, pages] = await Promise.all([
    input.client.getContext(input.signal).catch(() => null),
    input.client
      .listAccessibleSpaces(input.signal)
      .catch(() => [] as PluginSpaceSummary[]),
    input.client.listAccessiblePages({
      maxPages: input.maxPages,
      signal: input.signal,
    }),
  ]);

  const map = new Map<string, SpaceOverview>();
  for (const sp of spaces) {
    map.set(sp.id, {
      id: sp.id,
      name: sp.name.trim() || 'Untitled Space',
      pageCount: 0,
    });
  }
  for (const p of pages) {
    const existing = map.get(p.spaceId);
    if (existing) {
      existing.pageCount += 1;
    } else {
      map.set(p.spaceId, {
        id: p.spaceId,
        name: p.spaceName?.trim() || 'Untitled Space',
        pageCount: 1,
      });
    }
  }

  const scopes = ctx?.scopes ?? [];
  const canWrite = scopes.includes('pages:write');

  return {
    totalPages: pages.length,
    canWrite,
    spaces: Array.from(map.values()),
  };
};

export const buildMarkdownExportZip = async (input: {
  client: ColanodePluginClient;
  options: ExportOptions;
  maxPages: number;
  maxZipBytes: number;
  fetchConcurrency: number;
  signal?: AbortSignal;
}): Promise<ExportBuildResult> => {
  const { pages: details, spaceNameMap } = await collectScopedPages({
    client: input.client,
    scope: input.options.scope,
    spaceId: input.options.spaceId,
    pageId: input.options.pageId,
    maxPages: input.maxPages,
    fetchConcurrency: input.fetchConcurrency,
    signal: input.signal,
  });

  const usedPaths = new Set<string>();
  const zipEntries: ZipEntryInput[] = [];
  const manifestRows: string[] = [];
  let usedBytes = 0;
  let exportedAttachments = 0;
  let skippedAttachments = 0;

  for (const page of details) {
    const spaceName =
      spaceNameMap.get(page.spaceId) ||
      page.spaceName?.trim() ||
      'Untitled Space';
    const spaceDir = sanitizeFilename(spaceName, 'Untitled Space');
    const pageTitle = page.title.trim() || 'Untitled';
    const pageStem = sanitizeFilename(pageTitle, 'Untitled');

    const mdPath = allocateUniquePath(usedPaths, spaceDir, pageStem, '.md');
    const attachmentLinks: string[] = [];

    if (input.options.includeAttachments) {
      const files: PluginFileSummary[] = await input.client
        .listPageFiles(page.id, input.signal)
        .catch(() => []);

      for (const file of files) {
        if (usedBytes + file.size > input.maxZipBytes) {
          skippedAttachments += 1;
          continue;
        }

        const bin = await input.client
          .downloadFile(file.id, input.signal)
          .catch(() => null);
        if (!bin || usedBytes + bin.length > input.maxZipBytes) {
          skippedAttachments += 1;
          continue;
        }

        const { stem, ext } = splitExtension(file.name || file.id);
        const assetRelDir = `${spaceDir}/assets/${pageStem}`;
        const assetFullPath = allocateUniquePath(usedPaths, assetRelDir, stem, ext);
        const relativeFromMd = assetFullPath.slice(spaceDir.length + 1);

        zipEntries.push({ path: assetFullPath, data: bin });
        usedBytes += bin.length;
        exportedAttachments += 1;

        const encodedRel = relativeFromMd
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const isImage =
          file.subtype === 'image' || file.mimeType.startsWith('image/');
        attachmentLinks.push(
          isImage
            ? `![${file.name}](${encodedRel})`
            : `- [${file.name}](${encodedRel})`
        );
      }
    }

    const mdParts: string[] = [];
    if (input.options.includeFrontmatter) {
      mdParts.push(
        [
          '---',
          `title: ${JSON.stringify(pageTitle)}`,
          `space: ${JSON.stringify(spaceName)}`,
          `nodeId: ${JSON.stringify(page.id)}`,
          `createdAt: ${JSON.stringify(page.createdAt)}`,
          `updatedAt: ${JSON.stringify(page.updatedAt ?? page.createdAt)}`,
          '---',
          '',
        ].join('\n')
      );
    }

    mdParts.push(`# ${pageTitle}\n`);
    const normalizedBody = normalizeMarkdownBody(page.text);
    if (normalizedBody.length > 0) {
      mdParts.push(`${normalizedBody}\n`);
    }

    if (attachmentLinks.length > 0) {
      mdParts.push('\n## Attachments\n');
      mdParts.push(`${attachmentLinks.join('\n\n')}\n`);
    }

    const mdBuffer = Buffer.from(mdParts.join('\n'), 'utf-8');
    const mtime = new Date(page.updatedAt ?? page.createdAt);
    zipEntries.push({
      path: mdPath,
      data: mdBuffer,
      mtime: Number.isNaN(mtime.getTime()) ? new Date() : mtime,
    });
    usedBytes += mdBuffer.length;
    manifestRows.push('- `' + mdPath + '` (' + spaceName + ')');
  }

  const now = new Date();
  const dateTag = now.toISOString().slice(0, 10);
  const summaryLines = [
    '# Colanode Markdown Export',
    '',
    `- Exported at: ${now.toISOString()}`,
    `- Scope: ${input.options.scope}`,
    `- Pages exported: ${details.length}`,
    `- Attachments bundled: ${exportedAttachments}`,
    `- Attachments skipped (size budget): ${skippedAttachments}`,
    '',
    '## Included Pages',
    '',
    ...(manifestRows.length > 0
      ? manifestRows
      : ['*(No accessible pages in this scope)*']),
    '',
  ];
  zipEntries.unshift({
    path: 'README.md',
    data: Buffer.from(summaryLines.join('\n'), 'utf-8'),
    mtime: now,
  });

  return {
    zipBuffer: createZipBuffer(zipEntries),
    filename: `colanode-markdown-export-${dateTag}.zip`,
    exportedPages: details.length,
    exportedAttachments,
    skippedAttachments,
  };
};
