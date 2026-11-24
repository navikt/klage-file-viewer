import type { PdfDocumentObject, PdfEngine, PdfPageObject, Rotation } from '@embedpdf/models';
import { useEffect, useRef, useState } from 'react';
import type { NormalizedRect } from '@/files/pdf/highlights/types';
import { getOcrStatus, type OcrStatus } from '@/files/pdf/ocr/ocr-status';
import { createTextPageWordFilter, type OcrWord, toOcrWords } from '@/files/pdf/ocr/ocr-words';
import { type RecognizedImage, recognizeImage } from '@/files/pdf/ocr/recognize';
import { ocrQueue } from '@/files/pdf/ocr/task-queue';
import { GLYPH_FLAG_EMPTY, GLYPH_FLAG_SPACE } from '@/files/pdf/selection/types';

/** OCR words per page index. Pages without OCR words are left out. */
type PdfOcrWords = ReadonlyMap<number, OcrWord[]>;

/** Clockwise quarter turns of the text per page index. Pages with PDF text, or whose rotation is unknown, are left out. */
type TextRotations = ReadonlyMap<number, Rotation>;

interface UsePdfOcrOptions {
  engine: PdfEngine | null;
  /** Text is read from this — the flattened copy when there is one. */
  doc: PdfDocumentObject | null;
  /** Pages are rasterised from this — always the file as opened. */
  renderDoc: PdfDocumentObject | null;
  /** Visible page numbers (1-based). These pages are recognised first. */
  visiblePages: ReadonlySet<number>;
  /** When `false`, nothing is recognised. */
  enabled: boolean;
}

interface PdfOcrState {
  doc: PdfDocumentObject | null;
  words: PdfOcrWords;
  textRotations: TextRotations;
  /** Indices of pages whose recognition has finished. */
  recognizedPages: ReadonlySet<number>;
  failedPages: ReadonlySet<number>;
}

interface PdfOcr {
  words: PdfOcrWords;
  textRotations: TextRotations;
  status: OcrStatus;
}

interface PageText {
  words: OcrWord[];
  /** Clockwise quarter turns of the text, or `null` on pages with PDF text and when it is unknown. */
  textRotation: Rotation | null;
}

/** Scale factor used when rendering pages for OCR (~216 DPI on A4). */
const OCR_SCALE = 3;

/**
 * PDFium can return random Unicode (e.g. CJK + control chars) for pages where
 * the "text" is actually a rasterised image. We look for at least one sequence
 * of 2+ consecutive letters or digits, which any real text will have.
 */
const READABLE_TEXT_PATTERN = /[\p{L}\p{N}]{2,}/u;

const NO_WORDS: PdfOcrWords = new Map();
const NO_ROTATIONS: TextRotations = new Map();
const NO_PAGES: ReadonlySet<number> = new Set();
const NO_PAGE_TEXT: PageText = { words: [], textRotation: null };
const DISABLED: PdfOcr = { words: NO_WORDS, textRotations: NO_ROTATIONS, status: { type: 'disabled' } };

// Recognised text per rendered document and page, kept while the document is in use.
const recognizedCache = new WeakMap<PdfDocumentObject, Map<number, RecognizedImage>>();
// OCR text per text document and page, kept while the document is in use.
const pageTextCache = new WeakMap<PdfDocumentObject, Map<number, PageText>>();

/**
 * Recognises the text on every page of the document in the background, visible pages first.
 * On pages that already have PDF text, that text is painted out, so only text outside it is read, e.g. in logos and stamps.
 */
export const usePdfOcr = ({ engine, doc, renderDoc, visiblePages, enabled }: UsePdfOcrOptions): PdfOcr => {
  const [state, setState] = useState<PdfOcrState>({
    doc: null,
    words: NO_WORDS,
    textRotations: NO_ROTATIONS,
    recognizedPages: NO_PAGES,
    failedPages: NO_PAGES,
  });
  const visiblePagesRef = useRef(visiblePages);

  useEffect(() => {
    visiblePagesRef.current = visiblePages;
  }, [visiblePages]);

  useEffect(() => {
    if (!enabled || engine === null || doc === null || renderDoc === null) {
      return;
    }

    const cachedText = getPageCache(pageTextCache, doc);
    const initial: PdfOcrState = {
      doc,
      words: NO_WORDS,
      textRotations: NO_ROTATIONS,
      recognizedPages: NO_PAGES,
      failedPages: NO_PAGES,
    };
    setState([...cachedText].reduce((current, [index, text]) => countRecognizedPage(current, text, index), initial));

    const pages = doc.pages.filter((page) => !cachedText.has(page.index));
    const cancels = pages.map((page) =>
      ocrQueue.enqueue(
        async () => {
          const text = await getPageText(engine, doc, renderDoc, page).catch((error: unknown) => {
            setState((current) =>
              current.doc === doc ? { ...current, failedPages: new Set(current.failedPages).add(page.index) } : current,
            );
            throw error;
          });

          setState((current) => (current.doc === doc ? countRecognizedPage(current, text, page.index) : current));
        },
        () => visiblePagesRef.current.has(page.index + 1),
      ),
    );

    return () => {
      for (const cancel of cancels) {
        cancel();
      }
    };
  }, [engine, doc, renderDoc, enabled]);

  if (!enabled) {
    return DISABLED;
  }

  const current = state.doc === doc;
  const words = current ? state.words : NO_WORDS;
  const textRotations = current ? state.textRotations : NO_ROTATIONS;
  const status = getOcrStatus({
    recognizedPages: current ? state.recognizedPages.size : 0,
    failedPages: current ? state.failedPages.size : 0,
    pageCount: doc?.pageCount ?? 1,
    hasWords: words.size > 0,
  });

  return { words, textRotations, status };
};

const countRecognizedPage = (
  state: PdfOcrState,
  { words, textRotation }: PageText,
  pageIndex: number,
): PdfOcrState => ({
  ...state,
  words: words.length > 0 ? new Map(state.words).set(pageIndex, words) : state.words,
  textRotations:
    textRotation === null ? state.textRotations : new Map(state.textRotations).set(pageIndex, textRotation),
  recognizedPages: new Set(state.recognizedPages).add(pageIndex),
});

const getPageText = async (
  engine: PdfEngine,
  doc: PdfDocumentObject,
  renderDoc: PdfDocumentObject,
  page: PdfPageObject,
): Promise<PageText> => {
  const cached = getPageCache(pageTextCache, doc).get(page.index);

  if (cached !== undefined) {
    return cached;
  }

  const renderPage = renderDoc.pages[page.index];

  if (renderPage === undefined) {
    return NO_PAGE_TEXT;
  }

  const textRects = await getPageTextRects(engine, doc, page);
  const { rotation, lines } = await recognizePage(engine, renderDoc, renderPage, textRects ?? []);

  const words = textRects === null ? toOcrWords(lines) : toOcrWords(lines, createTextPageWordFilter(textRects));
  // Pages with PDF text are shown the way the PDF has them, and too little text says little about how it is turned.
  const pageText = { words, textRotation: textRects === null && words.length > 0 ? rotation : null };

  getPageCache(pageTextCache, doc).set(page.index, pageText);

  return pageText;
};

/** Recognises the page's text. `textRects`, the PDF text, are painted out first, so only other text is read. */
const recognizePage = async (
  engine: PdfEngine,
  renderDoc: PdfDocumentObject,
  renderPage: PdfPageObject,
  textRects: NormalizedRect[],
): Promise<RecognizedImage> => {
  const cache = getPageCache(recognizedCache, renderDoc);
  const cached = cache.get(renderPage.index);

  if (cached !== undefined) {
    return cached;
  }

  const image = await engine
    .renderPage(renderDoc, renderPage, {
      scaleFactor: OCR_SCALE,
      rotation: 0,
      dpr: 1,
      imageType: 'image/png',
      imageQuality: 1,
      withForms: true,
      withAnnotations: true,
    })
    .toPromise();

  const recognized = await recognizeImage(
    image,
    renderPage.size.width * OCR_SCALE,
    renderPage.size.height * OCR_SCALE,
    textRects,
  );
  cache.set(renderPage.index, recognized);

  return recognized;
};

/** Boxes around the page's PDF text as fractions of the page, or `null` when the page has no readable text. */
const getPageTextRects = async (
  engine: PdfEngine,
  doc: PdfDocumentObject,
  page: PdfPageObject,
): Promise<NormalizedRect[] | null> => {
  const text = await engine.extractText(doc, [page.index]).toPromise();

  if (!READABLE_TEXT_PATTERN.test(text)) {
    return null;
  }

  const geometry = await engine.getPageGeometry(doc, page).toPromise();
  const { width, height } = page.size;

  return geometry.runs.flatMap((run) =>
    run.glyphs
      .filter((glyph) => (glyph.flags & (GLYPH_FLAG_SPACE | GLYPH_FLAG_EMPTY)) === 0)
      .map((glyph) => ({
        x: glyph.x / width,
        y: glyph.y / height,
        width: glyph.width / width,
        height: glyph.height / height,
      })),
  );
};

const getPageCache = <T>(
  caches: WeakMap<PdfDocumentObject, Map<number, T>>,
  doc: PdfDocumentObject,
): Map<number, T> => {
  const existing = caches.get(doc);

  if (existing !== undefined) {
    return existing;
  }

  const created = new Map<number, T>();
  caches.set(doc, created);

  return created;
};
