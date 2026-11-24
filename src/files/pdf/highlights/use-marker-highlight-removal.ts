import type { Rotation } from '@embedpdf/models';
import { useState } from 'react';
import { findHighlightAt } from '@/files/pdf/highlights/highlight-list';
import type { DocumentMarkerMode } from '@/files/pdf/highlights/marker-style';
import type { StoredHighlight } from '@/files/pdf/highlights/types';
import { screenToGlyph } from '@/files/pdf/selection/hit-test';

interface UseMarkerHighlightRemovalParams {
  /** The rotated page, as laid out. */
  contentRef: React.RefObject<HTMLElement | null>;
  /** Clockwise quarter turns of the page. */
  rotation: Rotation;
  markerMode: DocumentMarkerMode;
  /** Whether a text selection is being made. */
  isSelecting: boolean;
  markerHighlights: StoredHighlight[];
  onRemoveHighlight: (id: string) => void;
}

interface MarkerHighlightRemoval {
  /** The highlight under the pointer, while clicking would remove it. */
  hoveredHighlightId: string | null;
  onMouseDownCapture: (e: React.MouseEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
}

/**
 * In marker mode, clicking a marker highlight removes it, and hovering one marks it.
 * Removal and hover feedback are only active in marker mode, so ordinary text selection is never blocked.
 */
export const useMarkerHighlightRemoval = ({
  contentRef,
  rotation,
  markerMode,
  isSelecting,
  markerHighlights,
  onRemoveHighlight,
}: UseMarkerHighlightRemovalParams): MarkerHighlightRemoval => {
  const [hoveredHighlightId, setHoveredHighlightId] = useState<string | null>(null);

  const highlightAt = (clientX: number, clientY: number): StoredHighlight | undefined => {
    if (contentRef.current === null || markerHighlights.length === 0) {
      return undefined;
    }

    const rect = contentRef.current.getBoundingClientRect();
    const swapped = rotation === 1 || rotation === 3;
    const baseWidth = swapped ? rect.height : rect.width;
    const baseHeight = swapped ? rect.width : rect.height;

    if (baseWidth === 0 || baseHeight === 0) {
      return undefined;
    }

    const { x, y } = screenToGlyph(clientX - rect.left, clientY - rect.top, rotation, baseWidth, baseHeight);

    return findHighlightAt(markerHighlights, x / baseWidth, y / baseHeight);
  };

  const onMouseDownCapture = (e: React.MouseEvent<HTMLElement>) => {
    // Double and triple clicks pass through so word/line selection still works on top of a highlight.
    if (markerMode !== 'on' || e.button !== 0 || e.detail !== 1) {
      return;
    }

    const highlight = highlightAt(e.clientX, e.clientY);

    if (highlight === undefined) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    onRemoveHighlight(highlight.id);
    setHoveredHighlightId(null);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (markerMode !== 'on' || isSelecting || e.buttons !== 0) {
      return;
    }

    setHoveredHighlightId(highlightAt(e.clientX, e.clientY)?.id ?? null);
  };

  return {
    hoveredHighlightId: markerMode === 'on' && !isSelecting ? hoveredHighlightId : null,
    onMouseDownCapture,
    onPointerMove,
    onPointerLeave: () => setHoveredHighlightId(null),
  };
};
