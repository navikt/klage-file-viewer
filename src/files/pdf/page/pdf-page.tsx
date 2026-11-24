import type { PdfDocumentObject, PdfEngine, Rotation } from '@embedpdf/models';
import { useCallback, useRef } from 'react';
import { usePdfColorsInverted } from '@/context';
import { PageElement } from '@/files/page-element';
import { MarkerHighlightLayer } from '@/files/pdf/highlights/marker-highlight-layer';
import type { DocumentMarkerMode } from '@/files/pdf/highlights/marker-style';
import type { StoredHighlight } from '@/files/pdf/highlights/types';
import { useMarkerHighlightRemoval } from '@/files/pdf/highlights/use-marker-highlight-removal';
import { OcrWordLayer } from '@/files/pdf/ocr/ocr-word-layer';
import type { OcrWord } from '@/files/pdf/ocr/ocr-words';
import { getRotationMatrix } from '@/files/pdf/page/get-rotation-matrix';
import { PdfPageImage } from '@/files/pdf/page/pdf-page-image';
import { PasswordUnlockedOverlay } from '@/files/pdf/password/password-unlocked-overlay';
import { HighlightLayer } from '@/files/pdf/search/highlight-layer';
import type { HighlightRect } from '@/files/pdf/search/types';
import { PageSelectionLayer } from '@/files/pdf/selection/page-selection-layer';
import type { PageSelectionRange, ScreenPageGeometry } from '@/files/pdf/selection/types';
import { useClearOnOutsideMouseDown } from '@/files/pdf/selection/use-clear-on-outside-mouse-down';
import { PX_PER_PT } from '@/scale/constants';

interface PdfPageProps {
  engine: PdfEngine;
  /** Text layers read from this — the flattened copy when there is one. */
  doc: PdfDocumentObject;
  /** Pages rasterise from this — always the file as opened. */
  renderDoc: PdfDocumentObject;
  pageIndex: number;
  scale: number;
  rotation: Rotation;
  visible: boolean;
  highlights?: HighlightRect[];
  currentMatchIndex?: number;
  onRotate: (pageIndex: number) => void;
  onRegisterElement: (pageNumber: number, element: HTMLDivElement | null) => void;
  selectionRange: PageSelectionRange | null;
  isSelecting: boolean;
  clearSelection: () => void;
  onTextChange: (pageIndex: number) => void;
  onMouseDown: (pageIndex: number, charIndex: number, detail: number, extend: boolean) => void;
  geometryRegistry: React.RefObject<Map<number, ScreenPageGeometry>>;
  showPasswordOverlay?: boolean;
  /** Words found by OCR on this page, if any. */
  ocrWords: OcrWord[] | undefined;
  /** Whether to show which words come from OCR. */
  showOcrWords: boolean;
  markerHighlights: StoredHighlight[];
  markerMode: DocumentMarkerMode;
  onRemoveHighlight: (id: string) => void;
}

export const PdfPage = ({
  engine,
  doc,
  renderDoc,
  pageIndex,
  scale,
  rotation,
  visible,
  highlights,
  currentMatchIndex,
  onRotate,
  onRegisterElement,
  selectionRange,
  isSelecting,
  clearSelection,
  onTextChange,
  onMouseDown,
  geometryRegistry,
  showPasswordOverlay,
  ocrWords,
  showOcrWords,
  markerHighlights,
  markerMode,
  onRemoveHighlight,
}: PdfPageProps) => {
  const pageNumber = pageIndex + 1;
  const contentRef = useRef<HTMLDivElement>(null);
  const colorsInverted = usePdfColorsInverted();
  const { hoveredHighlightId, onMouseDownCapture, onPointerMove, onPointerLeave } = useMarkerHighlightRemoval({
    contentRef,
    rotation,
    markerMode,
    isSelecting,
    markerHighlights,
    onRemoveHighlight,
  });

  const handleRef = useCallback(
    (el: HTMLDivElement | null) => {
      onRegisterElement(pageNumber, el);
    },
    [onRegisterElement, pageNumber],
  );

  useClearOnOutsideMouseDown(contentRef, selectionRange !== null, clearSelection);

  const page = doc.pages[pageIndex];
  const renderPage = renderDoc.pages[pageIndex];

  if (page === undefined || renderPage === undefined) {
    return null;
  }

  const scaleFactor = (scale / 100) * PX_PER_PT;
  const baseWidth = page.size.width * scaleFactor;
  const baseHeight = page.size.height * scaleFactor;
  const swapped = rotation === 1 || rotation === 3;
  const width = swapped ? baseHeight : baseWidth;
  const height = swapped ? baseWidth : baseHeight;

  const rotationMatrix = getRotationMatrix(rotation, baseWidth, baseHeight);

  return (
    <PageElement ref={handleRef} pageNumber={pageNumber} onRotate={() => onRotate(pageIndex)}>
      <div
        ref={contentRef}
        className="relative"
        style={{ width, height }}
        data-klage-file-viewer-marker-hover={hoveredHighlightId === null ? undefined : true}
        onMouseDownCapture={onMouseDownCapture}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      >
        <div
          data-klage-file-viewer-page-content
          className="relative select-none"
          style={{
            width: baseWidth,
            height: baseHeight,
            transformOrigin: '0 0',
            transform: rotationMatrix,
          }}
        >
          <PdfPageImage engine={engine} doc={renderDoc} page={renderPage} visible={visible} />
          <MarkerHighlightLayer
            highlights={markerHighlights}
            hoveredHighlightId={hoveredHighlightId}
            inverted={colorsInverted}
          />
          <PageSelectionLayer
            engine={engine}
            doc={doc}
            pageIndex={pageIndex}
            page={page}
            scale={scale}
            rotation={rotation}
            baseWidth={baseWidth}
            baseHeight={baseHeight}
            visible={visible}
            selectionRange={selectionRange}
            isSelecting={isSelecting}
            onMouseDown={onMouseDown}
            geometryRegistry={geometryRegistry}
            markerMode={markerMode}
            ocrWords={ocrWords ?? NO_OCR_WORDS}
            onTextChange={onTextChange}
          />
          {highlights !== undefined && highlights.length > 0 ? (
            <HighlightLayer highlights={highlights} currentMatchIndex={currentMatchIndex ?? 0} />
          ) : null}
          {showOcrWords ? <OcrWordLayer words={ocrWords ?? NO_OCR_WORDS} /> : null}
        </div>
        {showPasswordOverlay === true ? <PasswordUnlockedOverlay /> : null}
      </div>
    </PageElement>
  );
};

const NO_OCR_WORDS: OcrWord[] = [];
