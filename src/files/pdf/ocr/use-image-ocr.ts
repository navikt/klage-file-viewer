import type { Rotation } from '@embedpdf/models';
import { useEffect, useState } from 'react';
import { getOcrStatus, type OcrStatus } from '@/files/pdf/ocr/ocr-status';
import { type OcrWord, toOcrWords } from '@/files/pdf/ocr/ocr-words';
import { recognizeImage } from '@/files/pdf/ocr/recognize';
import { ocrQueue } from '@/files/pdf/ocr/task-queue';

interface ImageOcrState {
  image: Blob | null;
  text: ImageText;
  outcome: ImageOcrOutcome;
}

interface ImageText {
  words: OcrWord[];
  /** Clockwise quarter turns of the text, or `null` when no text was found or its rotation is unknown. */
  textRotation: Rotation | null;
}

type ImageOcrOutcome = 'pending' | 'recognized' | 'failed';

interface ImageOcr extends ImageText {
  status: OcrStatus;
}

interface OcrImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Small images are enlarged so the long side has about this many pixels, which suits Tesseract. */
const MIN_LONG_SIDE = 2500;
const MAX_UPSCALE = 4;
/** Larger images are reduced to this, to keep recognition fast. */
const MAX_LONG_SIDE = 5000;

const NO_TEXT: ImageText = { words: [], textRotation: null };
const DISABLED: ImageOcr = { ...NO_TEXT, status: { type: 'disabled' } };

const textCache = new WeakMap<Blob, ImageText>();

/**
 * Recognises the text in an image in the background, unless `enabled` is `false`.
 * Recognition fails for images the browser cannot decode.
 */
export const useImageOcr = (image: Blob | null, enabled: boolean): ImageOcr => {
  const [state, setState] = useState<ImageOcrState>({ image: null, text: NO_TEXT, outcome: 'pending' });

  useEffect(() => {
    if (!enabled || image === null) {
      return;
    }

    const cached = textCache.get(image);
    setState({ image, text: cached ?? NO_TEXT, outcome: cached === undefined ? 'pending' : 'recognized' });

    if (cached !== undefined) {
      return;
    }

    return ocrQueue.enqueue(
      async () => {
        const text = await getImageText(image).catch((error: unknown) => {
          setState((current) => (current.image === image ? { ...current, outcome: 'failed' } : current));
          throw error;
        });
        textCache.set(image, text);
        setState((current) => (current.image === image ? { image, text, outcome: 'recognized' } : current));
      },
      () => true,
    );
  }, [image, enabled]);

  if (!enabled) {
    return DISABLED;
  }

  const outcome = state.image === image ? state.outcome : 'pending';
  const text = state.image === image ? state.text : NO_TEXT;
  const status = getOcrStatus({
    recognizedPages: outcome === 'recognized' ? 1 : 0,
    failedPages: outcome === 'failed' ? 1 : 0,
    pageCount: 1,
    hasWords: text.words.length > 0,
  });

  return { ...text, status };
};

const getImageText = async (image: Blob): Promise<ImageText> => {
  const { blob, width, height } = await toOcrImage(image);
  const recognized = await recognizeImage(blob, width, height);
  const words = toOcrWords(recognized.lines);

  return { words, textRotation: words.length > 0 ? recognized.rotation : null };
};

/**
 * Decodes the image the same way `<img>` shows it (including EXIF orientation) and resizes it for OCR.
 * Rejects when the browser cannot decode the image.
 */
const toOcrImage = async (image: Blob): Promise<OcrImage> => {
  const bitmap = await createImageBitmap(image);
  const scale = getOcrScale(Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');

  if (context === null) {
    bitmap.close();
    throw new Error('No 2D canvas context for text recognition');
  }

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return { blob: await canvas.convertToBlob({ type: 'image/png' }), width, height };
};

const getOcrScale = (longSide: number): number => {
  if (longSide < MIN_LONG_SIDE) {
    return Math.min(MIN_LONG_SIDE / longSide, MAX_UPSCALE);
  }

  return longSide > MAX_LONG_SIDE ? MAX_LONG_SIDE / longSide : 1;
};
