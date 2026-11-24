import type { Rotation } from '@embedpdf/models';
import { BodyShort, Loader } from '@navikt/ds-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFileViewerConfig } from '@/context';
import { type DocumentNavigation, FileHeader } from '@/file-header/file-header';
import type { ResolvedVariant } from '@/file-header/variant-types';
import { FileErrorLayout } from '@/files/file-error-layout';
import { PageElement } from '@/files/page-element';
import { NO_HIGHLIGHTS } from '@/files/pdf/highlights/highlight-store';
import { MarkerHighlightLayer } from '@/files/pdf/highlights/marker-highlight-layer';
import { getDocumentMarkerMode, getMarkerUnavailableClassName } from '@/files/pdf/highlights/marker-style';
import { useMarkerHighlightRemoval } from '@/files/pdf/highlights/use-marker-highlight-removal';
import { usePersistedHighlights } from '@/files/pdf/highlights/use-persisted-highlights';
import { useSelectionMarkers } from '@/files/pdf/highlights/use-selection-markers';
import { OcrWordLayer } from '@/files/pdf/ocr/ocr-word-layer';
import { useImageOcr } from '@/files/pdf/ocr/use-image-ocr';
import { getRotationMatrix } from '@/files/pdf/page/get-rotation-matrix';
import { usePersistedRotations } from '@/files/pdf/page/use-persisted-rotations';
import { PlaceholderWrapper } from '@/files/pdf/pdf-section-placeholder';
import { HighlightLayer } from '@/files/pdf/search/highlight-layer';
import type { SearchableSection } from '@/files/pdf/search/search';
import type { HighlightRect } from '@/files/pdf/search/types';
import { CopyTarget } from '@/files/pdf/selection/copy/copy-target';
import { useCopyHandler } from '@/files/pdf/selection/copy/use-copy-handler';
import { buildOcrPageGeometry } from '@/files/pdf/selection/ocr-geometry';
import { SelectionOverlay } from '@/files/pdf/selection/selection-overlay';
import { useClearOnOutsideMouseDown } from '@/files/pdf/selection/use-clear-on-outside-mouse-down';
import { useDocumentPointerTracking } from '@/files/pdf/selection/use-document-pointer-tracking';
import { useTextSelection } from '@/files/pdf/selection/use-text-selection';
import { useRegisterRefresh } from '@/hooks/use-refresh-registry';
import { usePrint } from '@/lib/print-frame';
import { useMarkerMode } from '@/marker-mode-context';
import { A4_WIDTH_PX } from '@/scale/constants';
import type { FileEntry } from '@/types';
import { useFileData } from '@/use-file-data';

interface LoadedImageSectionProps {
  file: FileEntry;
  headerVariant?: ResolvedVariant;
  scale: number;
  onPageCountReady: (pageCount: number) => void;
  onSearchableReady?: (section: SearchableSection | null) => void;
  highlights?: HighlightRect[];
  currentMatchIndex?: number;
  documentNavigation?: DocumentNavigation;
}

const NO_TEXT_ROTATIONS: ReadonlyMap<number, Rotation> = new Map();

interface NaturalSize {
  width: number;
  height: number;
}

export const LoadedImageSection = ({
  file,
  headerVariant,
  scale,
  onPageCountReady,
  onSearchableReady,
  highlights,
  currentMatchIndex,
  documentNavigation,
}: LoadedImageSectionProps) => {
  const { errorComponent: ErrorComponent, antiAliasing, ocr } = useFileViewerConfig();
  const imageRendering = antiAliasing ? 'auto' : 'pixelated';
  const { printBlob } = usePrint();
  const { data, isCurrent, fetching, error, refresh } = useFileData(file.url, file.query);
  const { words: ocrWords, textRotation, status: ocrStatus } = useImageOcr(data, ocr);
  const textRotations = useMemo(
    () => (textRotation === null ? NO_TEXT_ROTATIONS : new Map([[0, textRotation]])),
    [textRotation],
  );
  const { rotations, handleRotate } = usePersistedRotations(file.url, 1, textRotations);
  const rotation = rotations.get(0) ?? 0;
  const [showOcrWords, setShowOcrWords] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const pageElementsRef = useRef<Map<number, HTMLElement>>(new Map());
  const [naturalSize, setNaturalSize] = useState<NaturalSize | null>(null);

  const scaleFactor = scale / 100;
  const baseWidth = A4_WIDTH_PX * scaleFactor;
  const baseHeight = naturalSize !== null ? baseWidth * (naturalSize.height / naturalSize.width) : baseWidth;

  const {
    selection,
    isSelecting,
    clearSelection,
    clearPageSelection,
    handleMouseDown,
    handlePointerMove,
    handlePointerUp,
    getPageSelectionRange,
    geometryRegistry,
  } = useTextSelection();
  const copyTargetRef = useCopyHandler(null, null, selection, geometryRegistry);
  const geometry = useMemo(
    () => buildOcrPageGeometry(ocrWords, baseWidth, baseHeight),
    [ocrWords, baseWidth, baseHeight],
  );
  const selectionRange = getPageSelectionRange(0);

  useEffect(() => {
    geometryRegistry.current.set(0, geometry);
  }, [geometry, geometryRegistry]);

  // Char indices only hold for the text they were made from, so new OCR text or a new image clears the selection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ocrWords` is the trigger — zooming keeps the text
  useEffect(() => {
    clearPageSelection(0);
  }, [ocrWords, clearPageSelection]);

  useDocumentPointerTracking({
    isSelecting,
    rotations,
    geometryRegistry,
    pageElementsRef,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
  });
  useClearOnOutsideMouseDown(contentRef, selectionRange !== null, clearSelection);

  // Marker highlights belong to the shown variant, so they are left out while switching variants.
  const { markerMode } = useMarkerMode();
  const { highlightsByPage, addHighlights, removeHighlight } = usePersistedHighlights(
    isCurrent ? file.highlightsId : undefined,
    file.query?.format,
  );
  const highlightable = file.highlightsId !== undefined;
  const documentMarkerMode = getDocumentMarkerMode(markerMode, highlightable);
  const markerHighlights = highlightsByPage.get(0) ?? NO_HIGHLIGHTS;
  const { hoveredHighlightId, onMouseDownCapture, onPointerMove, onPointerLeave } = useMarkerHighlightRemoval({
    contentRef,
    rotation,
    markerMode: documentMarkerMode,
    isSelecting,
    markerHighlights,
    onRemoveHighlight: removeHighlight,
  });
  useSelectionMarkers({
    markerMode: documentMarkerMode,
    isSelecting,
    selection,
    geometryRegistry,
    addHighlights,
    clearSelection,
  });

  const handleRegisterElement = useCallback((element: HTMLDivElement | null) => {
    if (element === null) {
      pageElementsRef.current.delete(1);
    } else {
      pageElementsRef.current.set(1, element);
    }
  }, []);

  useRegisterRefresh(file.url, refresh);

  const handlePrint = useCallback(() => {
    if (data !== null) {
      printBlob(data, data.type || 'image/jpeg');
    }
  }, [data, printBlob]);

  const objectUrl = useMemo(() => {
    if (data === null) {
      return undefined;
    }

    return URL.createObjectURL(data);
  }, [data]);

  useEffect(() => {
    const url = objectUrl;

    return () => {
      if (url !== undefined) {
        URL.revokeObjectURL(url);
      }
    };
  }, [objectUrl]);

  useEffect(() => {
    onPageCountReady(1);
  }, [onPageCountReady]);

  useEffect(() => {
    onSearchableReady?.({ pdf: null, ocrWords: new Map([[0, ocrWords]]) });
  }, [ocrWords, onSearchableReady]);

  useEffect(() => () => onSearchableReady?.(null), [onSearchableReady]);

  const handleImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
  }, []);

  if (error !== undefined) {
    return (
      <FileErrorLayout
        file={file}
        headerVariant={headerVariant}
        isLoading={fetching}
        refresh={refresh}
        heading="Feil ved lasting av bilde"
        errorMessage={error}
        ErrorComponent={ErrorComponent}
        documentNavigation={documentNavigation}
      />
    );
  }

  if (objectUrl === undefined) {
    return (
      <>
        <FileHeader
          title={file.title}
          currentPage={null}
          numPages={null}
          newTabUrl={file.newTabUrl}
          downloadUrl={file.downloadUrl}
          variant={headerVariant}
          isLoading={fetching}
          refresh={refresh}
          documentNavigation={documentNavigation}
        />

        <PlaceholderWrapper scale={scale}>
          <Loader size="3xlarge" />
          <BodyShort>Laster bilde …</BodyShort>
        </PlaceholderWrapper>
      </>
    );
  }

  const swapped = rotation === 1 || rotation === 3;
  const containerWidth = swapped ? baseHeight : baseWidth;
  const containerHeight = swapped ? baseWidth : baseHeight;

  const transform = getRotationMatrix(rotation, baseWidth, baseHeight);

  return (
    <>
      <FileHeader
        title={file.title}
        currentPage={1}
        numPages={1}
        newTabUrl={file.newTabUrl}
        downloadUrl={file.downloadUrl}
        onPrint={handlePrint}
        variant={headerVariant}
        ocrStatus={ocrStatus}
        onOcrHoverChange={setShowOcrWords}
        isLoading={fetching}
        refresh={refresh}
        documentNavigation={documentNavigation}
      />

      <CopyTarget targetRef={copyTargetRef} />

      <PageElement ref={handleRegisterElement} pageNumber={1} onRotate={() => handleRotate(0)}>
        <div
          ref={contentRef}
          className={`relative ${getMarkerUnavailableClassName(documentMarkerMode === 'unavailable')}`}
          style={{ width: containerWidth, height: containerHeight }}
          data-klage-file-viewer-marker-hover={hoveredHighlightId === null ? undefined : true}
          onMouseDownCapture={onMouseDownCapture}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
        >
          <div
            data-klage-file-viewer-page-content
            className="shadow-ax-dialog relative select-none"
            style={{ width: baseWidth, height: baseHeight, transformOrigin: '0 0', transform }}
          >
            <img
              src={objectUrl}
              alt={file.title}
              className="block max-w-none"
              style={{ width: baseWidth, height: baseHeight, imageRendering }}
              onLoad={handleImageLoad}
              draggable={false}
            />
            <MarkerHighlightLayer
              highlights={markerHighlights}
              hoveredHighlightId={hoveredHighlightId}
              inverted={false}
            />
            <SelectionOverlay
              geometry={geometry}
              selectionRange={selectionRange}
              pageIndex={0}
              onMouseDown={handleMouseDown}
              isSelecting={isSelecting}
              rotation={rotation}
              baseWidth={baseWidth}
              baseHeight={baseHeight}
              markerMode={documentMarkerMode}
            />
            {highlights !== undefined && highlights.length > 0 ? (
              <HighlightLayer highlights={highlights} currentMatchIndex={currentMatchIndex ?? 0} />
            ) : null}
            {showOcrWords ? <OcrWordLayer words={ocrWords} /> : null}
          </div>
        </div>
      </PageElement>
    </>
  );
};
