import { useEffect } from 'react';
import type { DocumentMarkerMode } from '@/files/pdf/highlights/marker-style';
import { selectionToHighlights } from '@/files/pdf/highlights/selection-to-highlights';
import type { NewHighlight } from '@/files/pdf/highlights/types';
import type { ScreenPageGeometry, TextSelection } from '@/files/pdf/selection/types';

interface UseSelectionMarkersArgs {
  markerMode: DocumentMarkerMode;
  isSelecting: boolean;
  selection: TextSelection | null;
  geometryRegistry: React.RefObject<Map<number, ScreenPageGeometry>>;
  addHighlights: (highlights: NewHighlight[]) => void;
  clearSelection: () => void;
}

/**
 * In marker mode every finished text selection, the document's own text and OCR text alike,
 * becomes a highlight. Documents that cannot be highlighted keep no selection.
 */
export const useSelectionMarkers = ({
  markerMode,
  isSelecting,
  selection,
  geometryRegistry,
  addHighlights,
  clearSelection,
}: UseSelectionMarkersArgs): void => {
  useEffect(() => {
    if (markerMode === 'off' || isSelecting || selection === null || selection.ranges.length === 0) {
      return;
    }

    if (markerMode === 'on') {
      addHighlights(selectionToHighlights(selection, geometryRegistry.current));
    }

    clearSelection();
  }, [markerMode, isSelecting, selection, geometryRegistry, addHighlights, clearSelection]);
};
