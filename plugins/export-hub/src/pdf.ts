import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { ColanodePluginClient } from './colanode-client.js';
import { collectScopedPages, sanitizeFilename } from './exporter.js';

const execFileAsync = promisify(execFile);

const MAX_PDF_IMAGE_BYTES = 10 * 1024 * 1024;
const SUPPORTED_IMAGE_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

export const escapeTypst = (text: string): string =>
  text.replace(/[\\#$@*_`<>\[\]~=+\-/]/g, (ch) => `\\${ch}`);

export interface PdfExportResult {
  pdfBuffer: Buffer;
  filename: string;
  exportedPages: number;
  embeddedImages: number;
}

export const buildPdfExport = async (input: {
  client: ColanodePluginClient;
  scope: 'workspace' | 'space' | 'page';
  spaceId?: string;
  pageId?: string;
  includeImages: boolean;
  includeToc: boolean;
  maxPages: number;
  fetchConcurrency: number;
  signal?: AbortSignal;
}): Promise<PdfExportResult> => {
  const { pages, spaceNameMap } = await collectScopedPages({
    client: input.client,
    scope: input.scope,
    spaceId: input.spaceId,
    pageId: input.pageId,
    maxPages: input.maxPages,
    fetchConcurrency: input.fetchConcurrency,
    signal: input.signal,
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'colanode-pdf-'));
  let embeddedImages = 0;
  let totalImageBytes = 0;

  try {
    const docTitle =
      pages.length === 1
        ? pages[0]!.title.trim() || 'Colanode Page'
        : input.scope === 'space' && pages.length > 0
          ? `${spaceNameMap.get(pages[0]!.spaceId) || 'Space'} — Notes`
          : 'Colanode Workspace Export';

    const nowStr = new Date().toISOString().slice(0, 10);
    const typLines: string[] = [
      '#set page(paper: "a4", margin: (x: 2cm, y: 2cm), numbering: "1 / 1")',
      '#set text(font: ("Noto Sans CJK TC", "Noto Sans CJK SC", "DejaVu Sans"), size: 10.5pt, fill: rgb("#111827"))',
      '#set par(leading: 0.72em, justify: false)',
      '#show heading.where(level: 1): it => block(above: 1.4em, below: 0.7em, text(size: 16pt, weight: "bold", fill: rgb("#0f172a"), it))',
      '#show heading.where(level: 2): it => block(above: 1.1em, below: 0.5em, text(size: 12.5pt, weight: "semibold", fill: rgb("#1e3a8a"), it))',
      '',
      `#text(size: 20pt, weight: "bold")[${escapeTypst(docTitle)}]`,
      '#v(0.2em)',
      `#text(size: 9.5pt, fill: rgb("#64748b"))[Exported on ${escapeTypst(nowStr)} · ${pages.length} page(s)]`,
      '#line(length: 100%, stroke: 0.6pt + rgb("#cbd5e1"))',
      '#v(0.6em)',
    ];

    if (input.includeToc && pages.length > 1) {
      typLines.push('#outline(title: [Table of Contents], indent: auto)');
      typLines.push('#pagebreak()');
    }

    if (pages.length === 0) {
      typLines.push(escapeTypst('No accessible pages found in this export scope.'));
    }

    for (let idx = 0; idx < pages.length; idx += 1) {
      const page = pages[idx]!;
      const spaceName =
        spaceNameMap.get(page.spaceId) ||
        page.spaceName?.trim() ||
        'Untitled Space';
      const title = page.title.trim() || 'Untitled';

      if (idx > 0) {
        typLines.push('#pagebreak()');
      }

      typLines.push(`= ${escapeTypst(title)}`);
      typLines.push(
        `#text(size: 9pt, fill: rgb("#64748b"))[Space: ${escapeTypst(spaceName)} · Updated: ${escapeTypst((page.updatedAt ?? page.createdAt).slice(0, 10))}]`
      );
      typLines.push('#v(0.4em)');

      const rawLines = (page.text || '').split(/\r?\n/);
      let hasBody = false;

      for (const rawLine of rawLines) {
        const trimmed = rawLine.trim();
        if (trimmed.length === 0) {
          typLines.push('');
          continue;
        }
        hasBody = true;

        const taskMatch = /^(?:[-*+]\s*)?\[([ xX])\]\s+(.*)$/.exec(trimmed);
        if (taskMatch) {
          const checked = taskMatch[1]?.toLowerCase() === 'x';
          const marker = checked ? '☑' : '☐';
          const body = taskMatch[2] ?? '';
          if (checked) {
            typLines.push(
              `- #text(fill: rgb("#64748b"))[${marker} #strike[${escapeTypst(body)}]]`
            );
          } else {
            typLines.push(`- ${marker} ${escapeTypst(body)}`);
          }
          continue;
        }

        typLines.push(`${escapeTypst(trimmed)} \\`);
      }

      if (!hasBody) {
        typLines.push('#text(fill: rgb("#94a3b8"))[(Empty page)]');
      }

      if (input.includeImages) {
        const files = await input.client
          .listPageFiles(page.id, input.signal)
          .catch(() => []);
        let imgSectionOpened = false;

        for (const file of files) {
          const ext = SUPPORTED_IMAGE_EXT[file.mimeType.toLowerCase()];
          if (!ext) continue;
          if (totalImageBytes + file.size > MAX_PDF_IMAGE_BYTES) continue;

          const bin = await input.client
            .downloadFile(file.id, input.signal)
            .catch(() => null);
          if (!bin || totalImageBytes + bin.length > MAX_PDF_IMAGE_BYTES) {
            continue;
          }

          const imgName = `img_${idx}_${embeddedImages}${ext}`;
          fs.writeFileSync(path.join(tmpDir, imgName), bin);
          totalImageBytes += bin.length;
          embeddedImages += 1;

          if (!imgSectionOpened) {
            typLines.push('');
            typLines.push('== Attachments');
            imgSectionOpened = true;
          }
          typLines.push(`#figure(image("${imgName}", width: 85%), caption: [${escapeTypst(file.name)}])`);
        }
      }
    }

    const inputTyp = path.join(tmpDir, 'document.typ');
    const outputPdf = path.join(tmpDir, 'document.pdf');
    fs.writeFileSync(inputTyp, typLines.join('\n'), 'utf-8');

    await execFileAsync(
      'typst',
      ['compile', '--root', tmpDir, inputTyp, outputPdf],
      { timeout: 30000 }
    );

    const pdfBuffer = fs.readFileSync(outputPdf);
    const stem = sanitizeFilename(docTitle, 'colanode-export');

    return {
      pdfBuffer,
      filename: `${stem}-${nowStr}.pdf`,
      exportedPages: pages.length,
      embeddedImages,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
};
