import type { ImageLike, RecognizeResult, Worker } from 'tesseract.js';

declare const __TESSERACT_CDN_URL__: string;

/**
 * Production: full internal CDN URL (baked in at build time).
 * Dev: undefined — worker/core served from local dev server, lang data from jsdelivr.
 */
const TESSERACT_CDN = __TESSERACT_CDN_URL__.length === 0 ? undefined : __TESSERACT_CDN_URL__;

/**
 * Sauvola thresholding separates text from its background locally, so photos and scans with uneven
 * light and tinted paper are read. The default, one threshold for the whole page, loses their text.
 */
const SAUVOLA_THRESHOLDING = '2';

/**
 * Sauvola window size, as a fraction of the DPI. The default (0.33) is too small for text near shadows and
 * paper edges in photos, so whole lines are lost.
 */
const SAUVOLA_WINDOW_SIZE = '0.5';

const LOCAL_THRESHOLDING = { thresholding_method: SAUVOLA_THRESHOLDING, thresholding_window_size: SAUVOLA_WINDOW_SIZE };

/**
 * Otsu thresholding, Tesseract's default: one threshold for the whole image. Reads faded text on even
 * backgrounds that Sauvola thresholding loses entirely.
 */
const GLOBAL_THRESHOLDING = { thresholding_method: '0' };

/** `local` (Sauvola) suits most images. `global` (Otsu) is a fallback for faded images where `local` finds nothing. */
export type Thresholding = 'local' | 'global';

/** The last queued use of the shared OCR worker. */
let ocrWorkerQueue: Promise<unknown> = Promise.resolve();

/** Create a shared worker on first use. */
const lazy = <T>(create: () => Promise<T>): (() => Promise<T>) => {
  let promise: Promise<T> | null = null;

  return () => {
    if (promise === null) {
      promise = create();
    }

    return promise;
  };
};

const getPaths = () => {
  const baseUrl = TESSERACT_CDN ?? `${window.location.origin}/tesseract`;

  return { workerPath: `${baseUrl}/worker.min.js`, corePath: `${baseUrl}/`, langPath: `${baseUrl}/lang/` };
};

/**
 * Recognise the text in an image with the shared worker, as blocks.
 *
 * Recognitions run one at a time, so a temporary switch to `global` thresholding never applies to
 * another recognition, such as a concurrent reread of a region. The worker is set back to `local`
 * thresholding afterwards, even if recognition fails.
 */
export const recognizeText = (image: ImageLike, thresholding: Thresholding): Promise<RecognizeResult> =>
  withOcrWorker(async (worker) => {
    if (thresholding === 'local') {
      return worker.recognize(image, {}, { blocks: true });
    }

    await worker.setParameters(GLOBAL_THRESHOLDING);

    try {
      return await worker.recognize(image, {}, { blocks: true });
    } finally {
      await worker.setParameters(LOCAL_THRESHOLDING);
    }
  });

/** The shared Tesseract worker that recognises text. */
const getOcrWorker = lazy(async (): Promise<Worker> => {
  const { createWorker } = await import('tesseract.js');

  return withLocalThresholding(await createWorker('nor+eng', undefined, getPaths()));
});

/** Runs `use` once every earlier use of the shared OCR worker has settled. */
const withOcrWorker = <T>(use: (worker: Worker) => Promise<T>): Promise<T> => {
  const result = ocrWorkerQueue.then(async () => use(await getOcrWorker()));
  ocrWorkerQueue = result.catch(() => undefined);

  return result;
};

/** The shared Tesseract worker that detects which way text is turned. Orientation detection needs the legacy engine. */
export const getOsdWorker = lazy(async (): Promise<Worker> => {
  const { createWorker, OEM } = await import('tesseract.js');

  return createWorker('osd', OEM.TESSERACT_ONLY, { ...getPaths(), legacyCore: true, legacyLang: true });
});

const withLocalThresholding = async (worker: Worker): Promise<Worker> => {
  await worker.setParameters(LOCAL_THRESHOLDING);

  return worker;
};
