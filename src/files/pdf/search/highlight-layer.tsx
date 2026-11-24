import { useCallback } from 'react';
import { useFileViewerConfig } from '@/context';
import type { HighlightRect } from '@/files/pdf/search/types';
import { toPercentRectStyle } from '@/lib/percent-rect-style';

interface HighlightLayerProps {
  highlights: HighlightRect[];
  currentMatchIndex: number;
}

export const HighlightLayer = ({ highlights, currentMatchIndex }: HighlightLayerProps) => {
  if (highlights.length === 0) {
    return null;
  }

  return (
    <div
      className="pdf-highlight-layer pointer-events-none absolute top-0 left-0 h-full w-full select-none"
      style={{ zIndex: 1 }}
    >
      {highlights.map((highlight, index) => (
        <Highlight
          // Keyed by position, so highlights are not remounted (and scrolled to) when earlier matches are found.
          // biome-ignore lint/suspicious/noArrayIndexKey: The position is the identity.
          key={index}
          highlight={highlight}
          isCurrent={highlight.matchIndex === currentMatchIndex}
        />
      ))}
    </div>
  );
};

interface HighlightProps {
  highlight: HighlightRect;
  isCurrent: boolean;
}

const Highlight = ({ highlight, isCurrent }: HighlightProps) => {
  const { smoothScrolling } = useFileViewerConfig();

  const scrollRef = useCallback(
    (element: HTMLSpanElement | null) => {
      if (element !== null && isCurrent) {
        element.scrollIntoView({ behavior: smoothScrolling ? 'smooth' : 'instant', block: 'center' });
      }
    },
    [isCurrent, smoothScrolling],
  );

  return (
    <span
      ref={scrollRef}
      data-match-index={highlight.matchIndex}
      className="absolute rounded-sm"
      style={{
        ...toPercentRectStyle(highlight),
        // Orange, so search matches are not confused with yellow marker highlights or blue selection.
        backgroundColor: isCurrent ? 'rgba(255, 120, 0, 0.6)' : 'rgba(255, 165, 0, 0.35)',
        outline: isCurrent ? '1px solid rgb(230, 90, 0)' : 'none',
        transition: 'background-color 150ms ease',
      }}
    />
  );
};
