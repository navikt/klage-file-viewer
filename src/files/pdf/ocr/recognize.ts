import type { Rotation } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import { getOsdWorker, recognizeText, type Thresholding } from '@/files/pdf/ocr/ocr-engine';
import { getNoiseRegions, placeInRegion, replaceReread } from '@/files/pdf/ocr/ocr-regions';
import { isSideways } from '@/files/pdf/ocr/ocr-rotation';
import { toOcrWords } from '@/files/pdf/ocr/ocr-words';
import { withResolution } from '@/files/pdf/ocr/resolution';

/** One recognised symbol (usually one character), positioned as fractions (0–1) of the upright image. */
export interface OcrRawSymbol extends NormalizedRect {
  text: string;
}

/** One recognised word, positioned as fractions (0–1) of the upright image. */
export interface OcrRawWord extends NormalizedRect {
  text: string;
  confidence: number;
  /** The word's symbols in reading order. Empty when Tesseract reports none. */
  symbols: OcrRawSymbol[];
  /** Clockwise quarter turns from the upright image to the image as displayed. */
  rotation: Rotation;
}

/** One recognised line, positioned as fractions (0–1) of the upright image. */
export interface OcrLine {
  y: number;
  height: number;
  confidence: number;
  words: OcrRawWord[];
}

/** The text recognised in an image. */
export interface RecognizedImage {
  /** Clockwise quarter turns of most of the text, or `null` when there is too little text to tell. */
  rotation: Rotation | null;
  lines: OcrLine[];
}

/** Margin, in pixels, painted around hidden areas, so no edges of their text are left to read. */
const HIDDEN_MARGIN = 2;

/**
 * Recognise the text in an image. `width` and `height` are the image's size in pixels.
 * `hidden` areas, as fractions of the image, are painted white first, so text there is not read.
 *
 * Tesseract only reads upright text, so sideways and upside-down images are turned
 * upright first. Positions are measured on the upright image.
 *
 * Text turned another way than the rest, such as a sideways stamp, reads as noise.
 * Each area of noise is read again on its own, turned its own way,
 * and replaces the words it covers.
 *
 * Images without hidden areas, such as photos and scans, are read again with global thresholding
 * when the first read finds no usable text, since faded text can be lost entirely by local thresholding.
 */
export const recognizeImage = async (
  original: Blob,
  width: number,
  height: number,
  hidden: NormalizedRect[] = [],
): Promise<RecognizedImage> => {
  const image = hidden.length === 0 ? original : await paintWhite(original, hidden);
  const rotation = await detectRotation(image);
  const imageRotation = rotation ?? 0;
  const firstRead = await recognizeTurned(image, width, height, imageRotation);
  const lines =
    hidden.length === 0 && !hasUsableText(firstRead)
      ? await retryWithGlobalThresholding(image, width, height, imageRotation, firstRead)
      : firstRead;
  const rereads = await Promise.all(
    getNoiseRegions(lines).map((region) => recognizeRegion(image, region, imageRotation)),
  );

  return { rotation, lines: replaceReread(lines, rereads.flat()) };
};

/** Reads the image again with global thresholding, keeping the first read unless the retry finds usable text. */
const retryWithGlobalThresholding = async (
  image: Blob,
  width: number,
  height: number,
  rotation: Rotation,
  firstRead: OcrLine[],
): Promise<OcrLine[]> => {
  const retry = await recognizeTurned(image, width, height, rotation, 'global');

  return hasUsableText(retry) ? retry : firstRead;
};

/** Whether any words pass the noise filters that images are read with. */
const hasUsableText = (lines: OcrLine[]): boolean => toOcrWords(lines).length > 0;

/** Reads the region if its text is turned another way than the image's. */
const recognizeRegion = async (image: Blob, region: NormalizedRect, imageRotation: Rotation): Promise<OcrLine[]> => {
  const crop = await cropImage(image, region);
  const rotation = await detectRotation(crop.blob);

  if (rotation === null || rotation === imageRotation) {
    return [];
  }

  return placeInRegion(await recognizeTurned(crop.blob, crop.width, crop.height, rotation), region, rotation);
};

const recognizeTurned = async (
  image: Blob,
  width: number,
  height: number,
  rotation: Rotation,
  thresholding: Thresholding = 'local',
): Promise<OcrLine[]> => {
  const upright = rotation === 0 ? image : await turnUpright(image, rotation);
  const sideways = isSideways(rotation);
  const uprightWidth = sideways ? height : width;
  const uprightHeight = sideways ? width : height;

  const { data } = await recognizeText(withResolution(upright), thresholding);

  if (data.blocks === null) {
    return [];
  }

  return data.blocks.flatMap((block) =>
    block.paragraphs.flatMap((paragraph) =>
      paragraph.lines.map((line) => ({
        y: line.bbox.y0 / uprightHeight,
        height: (line.bbox.y1 - line.bbox.y0) / uprightHeight,
        confidence: line.confidence,
        words: line.words.map((word) => ({
          ...normalizeBox(word.bbox, uprightWidth, uprightHeight),
          text: word.text,
          confidence: word.confidence,
          symbols: word.symbols.map((symbol) => ({
            ...normalizeBox(symbol.bbox, uprightWidth, uprightHeight),
            text: symbol.text,
          })),
          rotation,
        })),
      })),
    ),
  );
};

/**
 * Clockwise quarter turns of the text in the image, or `null` if there is too little text to tell
 * or orientation detection is unavailable.
 */
const detectRotation = async (image: Blob): Promise<Rotation | null> => {
  const degrees = await detectCounterClockwiseDegrees(image);

  switch (degrees) {
    case 90:
      return 3;
    case 180:
      return 2;
    case 270:
      return 1;
    case 0:
      return 0;
    default:
      return null;
  }
};

const detectCounterClockwiseDegrees = async (image: Blob): Promise<number | null> => {
  try {
    const worker = await getOsdWorker();
    const { data } = await worker.detect(withResolution(image));

    return data.orientation_degrees;
  } catch {
    return null;
  }
};

const turnUpright = async (image: Blob, rotation: Rotation): Promise<Blob> => {
  const bitmap = await createImageBitmap(image);
  const sideways = isSideways(rotation);
  const canvas = new OffscreenCanvas(sideways ? bitmap.height : bitmap.width, sideways ? bitmap.width : bitmap.height);
  const context = canvas.getContext('2d');

  if (context === null) {
    throw new Error('Could not turn the image upright');
  }

  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((-rotation * Math.PI) / 2);
  context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  bitmap.close();

  return canvas.convertToBlob({ type: 'image/png' });
};

const paintWhite = async (image: Blob, areas: NormalizedRect[]): Promise<Blob> => {
  const bitmap = await createImageBitmap(image);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');

  if (context === null) {
    bitmap.close();
    throw new Error('Could not paint over the image');
  }

  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  context.fillStyle = 'white';

  for (const area of areas) {
    context.fillRect(
      area.x * canvas.width - HIDDEN_MARGIN,
      area.y * canvas.height - HIDDEN_MARGIN,
      area.width * canvas.width + HIDDEN_MARGIN * 2,
      area.height * canvas.height + HIDDEN_MARGIN * 2,
    );
  }

  return canvas.convertToBlob({ type: 'image/png' });
};

interface Crop {
  blob: Blob;
  width: number;
  height: number;
}

/** Cuts `region`, in fractions, out of the image. */
const cropImage = async (image: Blob, region: NormalizedRect): Promise<Crop> => {
  const bitmap = await createImageBitmap(image);
  const left = Math.round(region.x * bitmap.width);
  const top = Math.round(region.y * bitmap.height);
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(region.width * bitmap.width)),
    Math.max(1, Math.round(region.height * bitmap.height)),
  );
  const context = canvas.getContext('2d');

  if (context === null) {
    bitmap.close();
    throw new Error('Could not crop the image');
  }

  context.drawImage(bitmap, -left, -top);
  bitmap.close();

  return { blob: await canvas.convertToBlob({ type: 'image/png' }), width: canvas.width, height: canvas.height };
};

interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const normalizeBox = (box: PixelBox, width: number, height: number): NormalizedRect => ({
  x: box.x0 / width,
  y: box.y0 / height,
  width: (box.x1 - box.x0) / width,
  height: (box.y1 - box.y0) / height,
});
