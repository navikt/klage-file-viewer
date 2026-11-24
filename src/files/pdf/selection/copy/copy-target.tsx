interface CopyTargetProps {
  targetRef: React.RefObject<HTMLDivElement | null>;
}

/** Hidden element holding the selected text in a real browser selection, for native Copy and context menus. */
export const CopyTarget = ({ targetRef }: CopyTargetProps) => (
  <div
    ref={targetRef}
    aria-hidden
    tabIndex={-1}
    data-klage-file-viewer-copy-target
    style={{
      position: 'absolute',
      top: -9999,
      left: -9999,
      width: 1,
      height: 1,
      overflow: 'hidden',
      whiteSpace: 'pre',
    }}
  />
);
