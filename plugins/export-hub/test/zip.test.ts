import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { crc32, createZipBuffer } from '../src/zip.js';

describe('createZipBuffer', () => {
  it('writes valid PKZIP with UTF-8 CJK filename and DEFLATE payload', () => {
    const content = 'Hello Colanode! '.repeat(40);
    const zip = createZipBuffer([
      { path: 'memo/0108-0109小琉球.md', data: content },
      { path: 'tiny.txt', data: 'ok' },
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt16LE(6) & 0x0800).toBe(0x0800);
    expect(zip.readUInt16LE(8)).toBe(8);
    expect(zip.readUInt32LE(14)).toBe(crc32(Buffer.from(content, 'utf-8')));
    const compLen = zip.readUInt32LE(18);
    const nameLen = zip.readUInt16LE(26);
    expect(zip.subarray(30, 30 + nameLen).toString('utf-8')).toBe('memo/0108-0109小琉球.md');
    expect(zlib.inflateRawSync(zip.subarray(30 + nameLen, 30 + nameLen + compLen)).toString('utf-8')).toBe(content);
  });
});
