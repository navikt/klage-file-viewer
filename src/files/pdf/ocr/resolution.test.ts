import { describe, expect, it } from 'bun:test';
import { crc32 } from 'node:zlib';
import { PHYS_CHUNK, withResolution } from '@/files/pdf/ocr/resolution';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('withResolution', () => {
  it('has a valid pHYs chunk', () => {
    const view = new DataView(PHYS_CHUNK.buffer);

    expect(crc32(PHYS_CHUNK.subarray(4, 17))).toBe(view.getUint32(17));
  });

  it('places the pHYs chunk right after the IHDR chunk', async () => {
    const ihdr = [0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...new Array<number>(17).fill(1)];
    const rest = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
    const png = new Blob([new Uint8Array([...PNG_SIGNATURE, ...ihdr, ...rest])]);

    const bytes = new Uint8Array(await withResolution(png).arrayBuffer());

    expect([...bytes]).toEqual([...PNG_SIGNATURE, ...ihdr, ...PHYS_CHUNK, ...rest]);
  });
});
