import { useCallback, useEffect, useRef, useState } from 'react';
import {
  expandToClusters,
  expandToLineBoundary,
  expandToWordBoundary,
  getTotalCharCount,
} from '@/files/pdf/selection/text-boundaries';
import type { PageSelectionRange, ScreenPageGeometry, TextSelection } from '@/files/pdf/selection/types';

interface SelectionAnchor {
  pageIndex: number;
  charIndex: number;
}

interface UseTextSelectionResult {
  selection: TextSelection | null;
  isSelecting: boolean;
  /**
   * Called on mousedown — receives the browser's click-count via e.detail.
   * With `extend`, a single click extends the current selection from its anchor.
   */
  handleMouseDown: (pageIndex: number, charIndex: number, detail: number, extend: boolean) => void;
  /** Called on pointermove while selecting. */
  handlePointerMove: (pageIndex: number, charIndex: number) => void;
  /** Called on pointerup. */
  handlePointerUp: () => void;
  clearSelection: () => void;
  /** Clear the selection if it involves the page, e.g. because the page's text changed. */
  clearPageSelection: (pageIndex: number) => void;
  getPageSelectionRange: (pageIndex: number) => PageSelectionRange | null;
  /** Registry for page geometry — each PdfPage registers its geometry here for word/line selection. */
  geometryRegistry: React.RefObject<Map<number, ScreenPageGeometry>>;
}

export const useTextSelection = (): UseTextSelectionResult => {
  const [selection, setSelection] = useState<TextSelection | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const anchorRef = useRef<SelectionAnchor | null>(null);
  const geometryRegistry = useRef<Map<number, ScreenPageGeometry>>(new Map());

  const clearSelection = useCallback(() => {
    setSelection(null);
    setIsSelecting(false);
    anchorRef.current = null;
  }, []);

  // Lets `clearPageSelection` stay stable, so effects that depend on it only run when their own inputs change.
  const selectionRef = useRef(selection);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const clearPageSelection = useCallback(
    (pageIndex: number) => {
      const anchoredHere = anchorRef.current?.pageIndex === pageIndex;
      const selectedHere = selectionRef.current?.ranges.some((range) => range.pageIndex === pageIndex) === true;

      if (anchoredHere || selectedHere) {
        clearSelection();
      }
    },
    [clearSelection],
  );

  // Clear selection on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selection !== null) {
        clearSelection();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selection, clearSelection]);

  const buildSelection = useCallback(
    (anchor: SelectionAnchor, current: { pageIndex: number; charIndex: number }): TextSelection => {
      // Determine forward vs backward
      const forward =
        anchor.pageIndex < current.pageIndex ||
        (anchor.pageIndex === current.pageIndex && anchor.charIndex <= current.charIndex);

      const startPage = forward ? anchor.pageIndex : current.pageIndex;
      const endPage = forward ? current.pageIndex : anchor.pageIndex;
      const startChar = forward ? anchor.charIndex : current.charIndex;
      const endChar = forward ? current.charIndex : anchor.charIndex;

      const ranges: PageSelectionRange[] = [];

      for (let pageIdx = startPage; pageIdx <= endPage; pageIdx++) {
        const geo = geometryRegistry.current.get(pageIdx);
        const totalChars = getTotalCharCount(geo);

        if (totalChars === 0) {
          continue;
        }

        const range = buildPageRange(pageIdx, totalChars, startPage, endPage, startChar, endChar);
        ranges.push(geo === undefined ? range : expandToClusters(geo, range));
      }

      return { ranges };
    },
    [],
  );

  /**
   * Primary handler — receives the browser's click count from `mousedown`
   * (`e.detail`), which correctly increments to 2 for double-click and 3+
   * for triple-click. `pointerdown` always reports `detail === 0` in most
   * browsers, so we must use `mousedown` for multi-click detection.
   */
  const handleMouseDown = useCallback(
    (pageIndex: number, charIndex: number, detail: number, extend: boolean) => {
      if (charIndex < 0) {
        clearSelection();
        return;
      }

      // Shift-click → extend the selection from its anchor, and keep extending while dragging.
      if (extend && detail === 1 && anchorRef.current !== null) {
        setSelection(buildSelection(anchorRef.current, { pageIndex, charIndex }));
        setIsSelecting(true);
        return;
      }

      const geo = geometryRegistry.current.get(pageIndex);

      // Triple-click (or more) → line selection
      if (detail >= 3) {
        const bounds = expandToLineBoundary(geo, charIndex);

        if (bounds !== null) {
          anchorRef.current = { pageIndex, charIndex: bounds.from };
          setSelection({
            ranges: [{ pageIndex, startCharIndex: bounds.from, endCharIndex: bounds.to }],
          });
          setIsSelecting(false);
          return;
        }
      }

      // Double-click → word selection
      if (detail === 2) {
        const bounds = expandToWordBoundary(geo, charIndex);

        if (bounds !== null) {
          anchorRef.current = { pageIndex, charIndex: bounds.from };
          setSelection({
            ranges: [{ pageIndex, startCharIndex: bounds.from, endCharIndex: bounds.to }],
          });
          setIsSelecting(false);
          return;
        }
      }

      // Single click → start drag selection
      anchorRef.current = { pageIndex, charIndex };
      setSelection(null);
      setIsSelecting(true);
    },
    [clearSelection, buildSelection],
  );

  const handlePointerMove = useCallback(
    (pageIndex: number, charIndex: number) => {
      if (!isSelecting || anchorRef.current === null) {
        return;
      }

      if (charIndex < 0) {
        return;
      }

      const newSelection = buildSelection(anchorRef.current, { pageIndex, charIndex });
      setSelection(newSelection);
    },
    [isSelecting, buildSelection],
  );

  // A click without a drag keeps its anchor as a caret, so a following Shift-click extends from it.
  const handlePointerUp = useCallback(() => {
    if (!isSelecting) {
      return;
    }

    setIsSelecting(false);
  }, [isSelecting]);

  const getPageSelectionRange = useCallback(
    (pageIndex: number): PageSelectionRange | null => {
      if (selection === null) {
        return null;
      }

      return selection.ranges.find((r) => r.pageIndex === pageIndex) ?? null;
    },
    [selection],
  );

  return {
    selection,
    isSelecting,
    handleMouseDown,
    handlePointerMove,
    handlePointerUp,
    clearSelection,
    clearPageSelection,
    getPageSelectionRange,
    geometryRegistry,
  };
};

const buildPageRange = (
  pageIdx: number,
  totalChars: number,
  startPage: number,
  endPage: number,
  startChar: number,
  endChar: number,
): PageSelectionRange => {
  if (pageIdx === startPage && pageIdx === endPage) {
    return { pageIndex: pageIdx, startCharIndex: startChar, endCharIndex: endChar };
  }

  if (pageIdx === startPage) {
    return { pageIndex: pageIdx, startCharIndex: startChar, endCharIndex: totalChars - 1 };
  }

  if (pageIdx === endPage) {
    return { pageIndex: pageIdx, startCharIndex: 0, endCharIndex: endChar };
  }

  return { pageIndex: pageIdx, startCharIndex: 0, endCharIndex: totalChars - 1 };
};
