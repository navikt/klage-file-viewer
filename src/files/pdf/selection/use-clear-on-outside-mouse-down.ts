import { useEffect } from 'react';

const DOCUMENT_PAGES_SELECTOR = '[data-klage-file-viewer-document-pages]';

/**
 * Clear the selection when the left button is pressed outside `contentRef`, as long as `active`.
 * Shift-clicks on other pages of the same document extend the selection, so they keep it.
 */
export const useClearOnOutsideMouseDown = (
  contentRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  clearSelection: () => void,
): void => {
  useEffect(() => {
    if (!active) {
      return;
    }

    const handleDocumentMouseDown = (e: MouseEvent): void => {
      if (e.button !== 0 || isInside(contentRef.current, e.target)) {
        return;
      }

      if (e.shiftKey && isInside(contentRef.current?.closest<HTMLElement>(DOCUMENT_PAGES_SELECTOR) ?? null, e.target)) {
        return;
      }

      clearSelection();
    };

    document.addEventListener('mousedown', handleDocumentMouseDown);

    return () => document.removeEventListener('mousedown', handleDocumentMouseDown);
  }, [contentRef, active, clearSelection]);
};

const isInside = (container: HTMLElement | null, target: EventTarget | null): boolean =>
  container !== null && target instanceof Node && container.contains(target);
