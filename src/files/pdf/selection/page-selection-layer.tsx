import type { PdfDocumentObject, PdfEngine, PdfPageObject, Rotation } from '@embedpdf/models';
import { useEffect, useRef } from 'react';
import type { DocumentMarkerMode } from '@/files/pdf/highlights/marker-style';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { SelectionOverlay } from '@/files/pdf/selection/selection-overlay';
import type { PageSelectionRange, ScreenPageGeometry } from '@/files/pdf/selection/types';
import { usePageGeometry } from '@/files/pdf/selection/use-page-geometry';

/**
 * Inner component that calls `usePageGeometry` — extracted so the hook is not
 * called conditionally (the early return for `page === undefined` above would
 * violate the rules of hooks if the hook lived in the parent).
 */
interface PageSelectionLayerProps {
  engine: PdfEngine;
  doc: PdfDocumentObject;
  pageIndex: number;
  page: PdfPageObject;
  scale: number;
  rotation: Rotation;
  baseWidth: number;
  baseHeight: number;
  visible: boolean;
  selectionRange: PageSelectionRange | null;
  isSelecting: boolean;
  onMouseDown: (pageIndex: number, charIndex: number, detail: number, extend: boolean) => void;
  geometryRegistry: React.RefObject<Map<number, ScreenPageGeometry>>;
  markerMode: DocumentMarkerMode;
  /** Words found by OCR on this page. They become selectable alongside the page's own text. */
  ocrWords: OcrWord[];
  /** Called when the page's text changes, e.g. when OCR text arrives, so selections on it can be cleared. */
  onTextChange: (pageIndex: number) => void;
}

export const PageSelectionLayer = ({
  engine,
  doc,
  pageIndex,
  page,
  scale,
  rotation,
  baseWidth,
  baseHeight,
  visible,
  selectionRange,
  isSelecting,
  onMouseDown,
  geometryRegistry,
  markerMode,
  ocrWords,
  onTextChange,
}: PageSelectionLayerProps) => {
  const { geometry } = usePageGeometry(engine, doc, page, scale, visible, ocrWords);
  const pageText = geometry?.pageText;
  const pageTextRef = useRef(pageText);

  // Char indices only hold for the text they were made from. Zooming keeps the text.
  useEffect(() => {
    if (pageTextRef.current === pageText) {
      return;
    }

    pageTextRef.current = pageText;
    onTextChange(pageIndex);
  }, [pageText, pageIndex, onTextChange]);

  // Register geometry in the shared registry so useTextSelection can access it for word/line expansion
  useEffect(() => {
    if (geometry !== null) {
      geometryRegistry.current.set(pageIndex, geometry);
    }

    return () => {
      geometryRegistry.current.delete(pageIndex);
    };
  }, [geometry, geometryRegistry, pageIndex]);

  return (
    <SelectionOverlay
      geometry={geometry}
      selectionRange={selectionRange}
      pageIndex={pageIndex}
      onMouseDown={onMouseDown}
      isSelecting={isSelecting}
      rotation={rotation}
      baseWidth={baseWidth}
      baseHeight={baseHeight}
      markerMode={markerMode}
    />
  );
};
