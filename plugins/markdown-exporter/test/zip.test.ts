import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { crc32, createZipBuffer } from '../src/zip.js';

describe('createZipBuffer', () => {
  it('writes valid PKZIP local headers, UTF-8 names, DEFLATE payload, and EOCD', () => {
    const content = 'Hello Colanode! '.repeat(40);
    const zip = createZipBuffer([
      { path: 'memo/0108-0109小琉球.md', data: content },
      { path: 'tiny.txt', data: 'ok' },
    ]);

    // Local header signature PK\x03\x04
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    // UTF-8 flag bit 11 set
    expect(zip.readUInt16LE(6) & 0x0800).toBe(0x0800);
    // Method = DEFLATE (8) for repetitive content
    expect(zip.readUInt16LE(8)).toBe(8);

    const expectedCrc = crc32(Buffer.from(content, 'utf-8'));
    expect(zip.readUInt32LE(14)).toBe(expectedCrc);

    const compLen = zip.readUInt32LE(18);
    const nameLen = zip.readUInt16LE(26);
    const name = zip.subarray(30, 30 + nameLen).toString('utf-8');
    expect(name).toBe('memo/0108-0109小琉球.md');

    const compData = zip.subarray(30 + nameLen, 30 + nameLen + compLen);
    expect(zlib.inflateRawSync(compData).toString('utf-8')).toBe(content);

    // EOCD at tail
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocdOffset + 8)).toBe(2);
  });
});
