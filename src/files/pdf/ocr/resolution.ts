/** The PNG signature (8 bytes) and IHDR chunk (25 bytes) come first, and pHYs must follow before the image data. */
const IHDR_END = 33;

const LENGTH = [0x00, 0x00, 0x00, 0x09];
const TYPE = [0x70, 0x48, 0x59, 0x73]; // "pHYs"
const PIXELS_PER_METRE = [0x00, 0x00, 0x21, 0x38]; // 8504, which is 216 DPI
const UNIT_METRE = 0x01;
const CRC = [0x45, 0x96, 0x31, 0x60];

/**
 * A PNG pHYs chunk saying 216 DPI, the same for both directions.
 * PDF pages are rendered for OCR at 3 × 72 DPI, and images are scaled to a similar size.
 */
export const PHYS_CHUNK = new Uint8Array([
  ...LENGTH,
  ...TYPE,
  ...PIXELS_PER_METRE,
  ...PIXELS_PER_METRE,
  UNIT_METRE,
  ...CRC,
]);

/**
 * Canvas PNGs carry no resolution. Without one, Tesseract assumes 70 DPI, and its orientation detection
 * warns about it in the console.
 */
export const withResolution = (png: Blob): Blob =>
  new Blob([png.slice(0, IHDR_END), PHYS_CHUNK, png.slice(IHDR_END)], { type: 'image/png' });
