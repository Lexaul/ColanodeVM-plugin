import crypto from 'node:crypto';

import type {
  ColanodePluginClient,
  PluginPageDetail,
} from './colanode-client.js';
import { collectScopedPages, sanitizeFilename } from './exporter.js';

export interface TransferNodeEntry {
  id: string;
  parentId: string | null;
  type: 'page' | 'folder';
  name: string;
  avatar?: string | null;
}

export interface TransferDocumentEntry {
  nodeId: string;
  content: unknown;
}

export interface TransferFileEntry {
  id: string;
  parentId: string;
  name: string;
  originalName: string;
  mimeType: string;
  extension: string;
  subtype: string;
  size: number;
  dataBase64: string;
}

export interface TransferBundle {
  format: 'colanode-transfer';
  version: 1;
  exportedAt: string;
  sourceWorkspaceId: string;
  rootName: string;
  nodes: TransferNodeEntry[];
  documents: TransferDocumentEntry[];
  files: TransferFileEntry[];
}

export interface TransferExportResult {
  filename: string;
  bundle: TransferBundle;
  skippedFiles: number;
}

export interface TransferImportResult {
  rootNodeId: string;
  importedNodes: number;
  importedFiles: number;
  skippedFiles: number;
}

const MAX_TRANSFER_NODES = 500;
const MAX_TRANSFER_RAW_BYTES = 13 * 1024 * 1024; // keeps base64 JSON safely under 20 MB Ingress limit

const generateBlockId = (): string =>
  `01blk${crypto.randomBytes(12).toString('hex').slice(0, 23)}`;

const orderTopologically = (pages: PluginPageDetail[]): PluginPageDetail[] => {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const ordered: PluginPageDetail[] = [];
  const visited = new Set<string>();

  const visit = (page: PluginPageDetail, stack: Set<string>): void => {
    if (visited.has(page.id) || stack.has(page.id)) {
      return;
    }
    stack.add(page.id);
    if (page.parentId && byId.has(page.parentId)) {
      visit(byId.get(page.parentId)!, stack);
    }
    stack.delete(page.id);
    visited.add(page.id);
    ordered.push(page);
  };

  for (const page of pages) {
    visit(page, new Set());
  }
  return ordered;
};

export const buildTransferExport = async (input: {
  client: ColanodePluginClient;
  scope: 'workspace' | 'space' | 'page';
  spaceId?: string;
  pageId?: string;
  includeAttachments: boolean;
  maxPages: number;
  fetchConcurrency: number;
  signal?: AbortSignal;
}): Promise<TransferExportResult> => {
  const ctx = await input.client.getContext(input.signal).catch(() => null);
  const { pages, spaceNameMap } = await collectScopedPages({
    client: input.client,
    scope: input.scope,
    spaceId: input.spaceId,
    pageId: input.pageId,
    includeRawBlocks: true,
    maxPages: Math.min(input.maxPages, MAX_TRANSFER_NODES),
    fetchConcurrency: input.fetchConcurrency,
    signal: input.signal,
  });

  const ordered = orderTopologically(pages);
  const includedIds = new Set(ordered.map((p) => p.id));

  const nodes: TransferNodeEntry[] = ordered.map((p) => ({
    id: p.id,
    parentId: p.parentId && includedIds.has(p.parentId) ? p.parentId : null,
    type: 'page',
    name: p.title.trim() || 'Untitled',
    avatar: p.avatar ?? null,
  }));

  const documents: TransferDocumentEntry[] = [];
  for (const page of ordered) {
    if (page.content && typeof page.content === 'object') {
      documents.push({ nodeId: page.id, content: page.content });
    }
  }

  const files: TransferFileEntry[] = [];
  let totalRawBytes = 0;
  let skippedFiles = 0;

  if (input.includeAttachments) {
    for (const page of ordered) {
      const pageFiles = await input.client
        .listPageFiles(page.id, input.signal)
        .catch(() => []);
      for (const file of pageFiles) {
        if (totalRawBytes + file.size > MAX_TRANSFER_RAW_BYTES) {
          skippedFiles += 1;
          continue;
        }
        const bin = await input.client
          .downloadFile(file.id, input.signal)
          .catch(() => null);
        if (!bin || totalRawBytes + bin.byteLength > MAX_TRANSFER_RAW_BYTES) {
          skippedFiles += 1;
          continue;
        }
        totalRawBytes += bin.byteLength;
        files.push({
          id: file.id,
          parentId: page.id,
          name: file.name,
          originalName: file.originalName ?? file.name,
          mimeType: file.mimeType,
          extension: file.extension ?? '',
          subtype: file.subtype,
          size: bin.byteLength,
          dataBase64: bin.toString('base64'),
        });
      }
    }
  }

  const rootName =
    ordered.length === 1
      ? ordered[0]!.title.trim() || 'export'
      : input.scope === 'space' && ordered.length > 0
        ? spaceNameMap.get(ordered[0]!.spaceId) || 'space-export'
        : 'workspace-export';

  const bundle: TransferBundle = {
    format: 'colanode-transfer',
    version: 1,
    exportedAt: new Date().toISOString(),
    sourceWorkspaceId: ctx?.workspaceId ?? 'unknown',
    rootName,
    nodes,
    documents,
    files,
  };

  const dateTag = bundle.exportedAt.slice(0, 10);
  const stem = sanitizeFilename(rootName, 'colanode-transfer');

  return {
    filename: `${stem}-${dateTag}.colanode.json`,
    bundle,
    skippedFiles,
  };
};

export const validateTransferBundle = (bundle: unknown): TransferBundle => {
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('Invalid transfer bundle payload.');
  }
  const b = bundle as Partial<TransferBundle>;
  if (
    b.format !== 'colanode-transfer' ||
    b.version !== 1 ||
    !Array.isArray(b.nodes) ||
    b.nodes.length === 0
  ) {
    throw new Error('Unsupported or empty .colanode.json transfer file.');
  }
  if (b.nodes.length > MAX_TRANSFER_NODES) {
    throw new Error(`Transfer file exceeds maximum allowed node count (${MAX_TRANSFER_NODES}).`);
  }

  const seen = new Set<string>();
  for (const node of b.nodes) {
    if (!node || typeof node.id !== 'string' || !node.id || seen.has(node.id)) {
      throw new Error('Transfer file contains missing or duplicate node IDs.');
    }
    if (node.parentId !== null && !seen.has(node.parentId)) {
      throw new Error('Transfer file hierarchy is invalid (parent must precede child).');
    }
    seen.add(node.id);
  }

  return b as TransferBundle;
};

export const importTransferBundle = async (input: {
  client: ColanodePluginClient;
  targetParentId: string;
  bundle: unknown;
  signal?: AbortSignal;
}): Promise<TransferImportResult> => {
  const bundle = validateTransferBundle(input.bundle);

  const nodeIdMap = new Map<string, string>();
  let rootNodeId = '';

  // 1. Create pages / folders in topological order
  for (const entry of bundle.nodes) {
    const mappedParentId =
      entry.parentId === null
        ? input.targetParentId
        : (nodeIdMap.get(entry.parentId) ?? input.targetParentId);

    const created = await input.client.createPage(
      {
        parentId: mappedParentId,
        title: entry.name || 'Untitled',
        type: entry.type === 'folder' ? 'folder' : 'page',
        avatar: entry.avatar ?? null,
      },
      input.signal
    );

    nodeIdMap.set(entry.id, created.id);
    if (!rootNodeId) {
      rootNodeId = created.id;
    }
  }

  // 2. Upload bundled files under their newly created parent pages
  const fileIdMap = new Map<string, string>();
  let importedFiles = 0;
  let skippedFiles = 0;

  for (const file of bundle.files ?? []) {
    const mappedParentId = nodeIdMap.get(file.parentId);
    if (!mappedParentId || !file.dataBase64) {
      skippedFiles += 1;
      continue;
    }
    try {
      const uploaded = await input.client.uploadFile(
        {
          parentId: mappedParentId,
          name: file.name,
          originalName: file.originalName || file.name,
          mimeType: file.mimeType || 'application/octet-stream',
          extension: file.extension || '',
          subtype: file.subtype || 'other',
          dataBase64: file.dataBase64,
        },
        input.signal
      );
      fileIdMap.set(file.id, uploaded.id);
      importedFiles += 1;
    } catch {
      skippedFiles += 1;
    }
  }

  // 3. Remap rich_text block/file/subpage IDs and initialize page documents
  for (const doc of bundle.documents ?? []) {
    const newPageId = nodeIdMap.get(doc.nodeId);
    if (!newPageId) continue;

    const raw = doc.content as {
      type?: string;
      blocks?: Record<
        string,
        {
          id: string;
          type: string;
          parentId: string;
          index: string;
          attrs?: Record<string, unknown>;
          content?: unknown[];
        }
      >;
    } | null;

    if (!raw || raw.type !== 'rich_text' || !raw.blocks) {
      continue;
    }

    const blockIdMap = new Map<string, string>();
    for (const [oldId, block] of Object.entries(raw.blocks)) {
      if (block.type === 'file') {
        const mappedFile = fileIdMap.get(oldId);
        if (mappedFile) blockIdMap.set(oldId, mappedFile);
        continue;
      }
      if (block.type === 'page' || block.type === 'folder') {
        const mappedChild = nodeIdMap.get(oldId);
        if (mappedChild) blockIdMap.set(oldId, mappedChild);
        continue;
      }
      blockIdMap.set(oldId, generateBlockId());
    }

    const nextBlocks: Record<string, unknown> = {};
    for (const [oldId, block] of Object.entries(raw.blocks)) {
      const newId = blockIdMap.get(oldId);
      if (!newId) continue;
      const newParentId =
        block.parentId === doc.nodeId
          ? newPageId
          : (blockIdMap.get(block.parentId) ?? newPageId);
      const nextAttrs =
        block.type === 'file' && block.attrs && typeof block.attrs === 'object'
          ? { ...block.attrs, id: newId }
          : block.attrs;
      nextBlocks[newId] = {
        ...block,
        id: newId,
        parentId: newParentId,
        ...(nextAttrs !== undefined ? { attrs: nextAttrs } : {}),
      };
    }

    await input.client.createPageDocument(
      newPageId,
      { type: 'rich_text', blocks: nextBlocks },
      input.signal
    );
  }

  return {
    rootNodeId,
    importedNodes: bundle.nodes.length,
    importedFiles,
    skippedFiles,
  };
};
