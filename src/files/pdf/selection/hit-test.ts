import type { Rotation } from '@embedpdf/models';
import type { ScreenPageGeometry, ScreenRunGlyph } from '@/files/pdf/selection/types';
import { GLYPH_FLAG_EMPTY, hasGlyphFlag } from '@/files/pdf/selection/types';

// ---------------------------------------------------------------------------
// Glyph bounds helpers
// ---------------------------------------------------------------------------

/** Read the effective bounding box of a glyph, preferring tight bounds. */
const glyphBounds = (g: ScreenRunGlyph): { gx: number; gy: number; gw: number; gh: number } => ({
  gx: g.tightX ?? g.x,
  gy: g.tightY ?? g.y,
  gw: g.tightWidth ?? g.width,
  gh: g.tightHeight ?? g.height,
});

/** Check whether a point falls inside a rectangle. */
const pointInRect = (px: number, py: number, rx: number, ry: number, rw: number, rh: number): boolean =>
  px >= rx && px <= rx + rw && py >= ry && py <= ry + rh;

// ---------------------------------------------------------------------------
// Hit-testing — adapted from EmbedPDF's `glyphAt` (two-pass approach)
// ---------------------------------------------------------------------------

/**
 * Default tolerance factor — multiplied by average glyph height to derive
 * the tolerance radius for the second pass. Matches Chromium's
 * `pdfium-page.cc` kTolerance of 1.5.
 */
const DEFAULT_TOLERANCE_FACTOR = 1.5;

/**
 * Two-pass hit-test mirroring PDFium's `FPDFText_GetCharIndexAtPos` /
 * `CPDF_TextPage::GetIndexAtPos`:
 *
 *  1. **Exact match**: return the glyph whose tight bounding box (or loose
 *     bbox if tight is unavailable) contains the point.
 *  2. **Tolerance expansion**: expand each glyph box by `tolerance/2` on
 *     every side, then pick the closest glyph by Manhattan distance.
 *
 * Using runs to quickly skip entire text objects that are nowhere near the
 * click point.
 */
export const glyphAt = (geo: ScreenPageGeometry, x: number, y: number): number => {
  // --- Pass 1: exact bounding-box match using tight bounds ---
  const exact = glyphAtExact(geo, x, y);

  if (exact !== -1) {
    return exact;
  }

  // --- Pass 2: tolerance-expanded match ---
  return glyphAtWithTolerance(geo, x, y, DEFAULT_TOLERANCE_FACTOR);
};

/** Pass 1: find a glyph whose tight bbox contains the point exactly. */
const glyphAtExact = (geo: ScreenPageGeometry, x: number, y: number): number => {
  for (const run of geo.runs) {
    if (!pointInRect(x, y, run.rect.x, run.rect.y, run.rect.width, run.rect.height)) {
      continue;
    }

    const hitIdx = run.glyphs.findIndex((g) => {
      if (hasGlyphFlag(g.flags, GLYPH_FLAG_EMPTY)) {
        return false;
      }

      const { gx, gy, gw, gh } = glyphBounds(g);

      return pointInRect(x, y, gx, gy, gw, gh);
    });

    if (hitIdx !== -1) {
      return run.charStart + hitIdx;
    }
  }

  return -1;
};

/** Pass 2: expand each glyph box by tolerance and pick closest by Manhattan distance. */
const glyphAtWithTolerance = (geo: ScreenPageGeometry, x: number, y: number, toleranceFactor: number): number => {
  const tolerance = computeTolerance(geo, toleranceFactor);

  if (tolerance <= 0) {
    return -1;
  }

  const halfTol = tolerance / 2;
  let bestIndex = -1;
  let bestDist = Number.POSITIVE_INFINITY;

  for (const run of geo.runs) {
    if (
      !pointInRect(
        x,
        y,
        run.rect.x - halfTol,
        run.rect.y - halfTol,
        run.rect.width + tolerance,
        run.rect.height + tolerance,
      )
    ) {
      continue;
    }

    for (let i = 0; i < run.glyphs.length; i++) {
      const g = run.glyphs[i];

      if (g === undefined || hasGlyphFlag(g.flags, GLYPH_FLAG_EMPTY)) {
        continue;
      }

      const { gx, gy, gw, gh } = glyphBounds(g);

      if (!pointInRect(x, y, gx - halfTol, gy - halfTol, gw + tolerance, gh + tolerance)) {
        continue;
      }

      const curXdif = Math.min(Math.abs(x - gx), Math.abs(x - (gx + gw)));
      const curYdif = Math.min(Math.abs(y - gy), Math.abs(y - (gy + gh)));
      const dist = curXdif + curYdif;

      if (dist < bestDist) {
        bestDist = dist;
        bestIndex = run.charStart + i;
      }
    }
  }

  return bestIndex;
};

/**
 * Derive a tolerance value from the average non-empty glyph height on the page.
 */
const computeTolerance = (geo: ScreenPageGeometry, factor: number): number => {
  let totalHeight = 0;
  let count = 0;

  for (const run of geo.runs) {
    for (const g of run.glyphs) {
      if (hasGlyphFlag(g.flags, GLYPH_FLAG_EMPTY)) {
        continue;
      }

      totalHeight += g.height;
      count++;
    }
  }

  if (count === 0) {
    return 0;
  }

  return (totalHeight / count) * factor;
};

// ---------------------------------------------------------------------------
// Vertical text bounds — fast check for whether a point is outside all text
// ---------------------------------------------------------------------------

/**
 * Get the vertical extent of all non-empty text runs on a page.
 * Returns `null` when the page contains no visible runs.
 *
 * Used to short-circuit the tolerance-based hit test during selection drags:
 * when the pointer Y is clearly above or below the text content, we skip
 * `glyphAt` (whose tolerance pass would catch nearby glyphs) and go straight
 * to `snapToNearest` for clean boundary snapping.
 */
export const getVerticalTextBounds = (geo: ScreenPageGeometry): { top: number; bottom: number } | null => {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;

  for (const run of geo.runs) {
    if (run.rect.width === 0 && run.rect.height === 0) {
      continue;
    }

    if (run.glyphs.length === 0) {
      continue;
    }

    top = Math.min(top, run.rect.y);
    bottom = Math.max(bottom, run.rect.y + run.rect.height);
  }

  return top < bottom ? { top, bottom } : null;
};

// ---------------------------------------------------------------------------
// Snap-to-nearest — used during selection drag when glyphAt returns -1
// ---------------------------------------------------------------------------

/**
 * Minimum vertical overlap ratio for a run to be considered on the same line
 * as the pointer's Y position. Matches the threshold used in text selection.
 */
const LINE_OVERLAP_THRESHOLD = 0.5;

/**
 * A cross-axis gap wider than this multiple of the line's own size splits a
 * collected line into separate segments. Narrower gaps never reach the snapping
 * code, since `glyphAt` matches within the same radius.
 */
const LINE_SPLIT_GAP_FACTOR = DEFAULT_TOLERANCE_FACTOR;

/**
 * When the pointer is within a page's bounds but `glyphAt` returns -1
 * (no glyph under the pointer), snap to the nearest character.
 *
 * Mirrors native browser text-selection behaviour:
 *  - **Above or below all text** → the first or last line
 *  - **Between lines** → the nearer line, split at the middle of the gap
 *  - **Within the chosen line** → the character straight across from the
 *    pointer, or the line's start or end when the pointer is beyond its side
 *
 * On a multi-column page several lines share the same position on the line
 * axis, and a form or table row holds several runs side by side. The segment
 * nearest on the cross axis wins, so a pointer in a gutter snaps to the content
 * beside it instead of jumping past it.
 *
 * For pages with inherent /Rotate 90°/270°, text lines are vertical
 * columns. The "line" and "cross" axes are swapped accordingly. When
 * the inherent rotation causes reading order to run opposite to the
 * spatial cross-axis direction (/Rotate 180 or 270), line start and end
 * are swapped.
 *
 * Runs turned another way than the page, such as sideways OCR stamps, use
 * their own rotation. Each orientation picks its own target line, and the
 * line nearest the pointer wins.
 */
export const snapToNearest = (geo: ScreenPageGeometry, x: number, y: number): number => {
  const lines = collectLines(geo);
  const rotations = [...new Set(lines.map((line) => line.rotation))];

  const candidates = rotations.flatMap((rotation) => {
    const { lineCoord, crossCoord } = toLineAxes(rotation, x, y);
    const target = findTargetLine(
      lines.filter((line) => line.rotation === rotation),
      lineCoord,
      crossCoord,
    );

    return target === null ? [] : [target];
  });

  const line = findNearest(candidates, (candidate) => distanceToLine(candidate, x, y));

  if (line === null) {
    return -1;
  }

  const rotated = isVertical(line.rotation);
  const { crossCoord } = toLineAxes(line.rotation, x, y);

  // Cross-axis reversed: for /Rotate 180 (2) and 270 (3), within-line
  // reading order runs opposite to the spatial cross-axis direction.
  const crossReversed = line.rotation === 2 || line.rotation === 3;

  if (crossCoord >= line.crossEnd) {
    return crossReversed ? line.charStart : line.charEnd;
  }

  if (crossCoord <= line.crossStart) {
    return crossReversed ? line.charEnd : line.charStart;
  }

  return charAcrossFrom(geo, line, crossCoord, rotated);
};

interface LineAxes {
  /** The pointer on the axis lines are stacked along (Y for horizontal text, X for vertical). */
  lineCoord: number;
  /** The pointer on the axis a line reads along (X for horizontal text, Y for vertical). */
  crossCoord: number;
}

/** Whether text with this rotation runs in vertical columns. */
const isVertical = (rotation: Rotation | undefined): boolean => rotation === 1 || rotation === 3;

const toLineAxes = (rotation: Rotation | undefined, x: number, y: number): LineAxes =>
  isVertical(rotation) ? { lineCoord: x, crossCoord: y } : { lineCoord: y, crossCoord: x };

/** Distance from the pointer to the line's box, or 0 inside it. */
const distanceToLine = (line: LineBounds, x: number, y: number): number => {
  const { lineCoord, crossCoord } = toLineAxes(line.rotation, x, y);

  return Math.hypot(
    distanceToExtent(lineCoord, line.lineStart, line.lineEnd),
    distanceToExtent(crossCoord, line.crossStart, line.crossEnd),
  );
};

/** The line beside the pointer, or else the nearer of the lines above and below it. */
const findTargetLine = (lines: LineBounds[], lineCoord: number, crossCoord: number): LineBounds | null => {
  const beside = lines.filter((line) => lineCoord >= line.lineStart && lineCoord <= line.lineEnd);

  if (beside.length > 0) {
    return nearestOnCrossAxis(beside, crossCoord);
  }

  const before = nearestRow(lines, (line) => (line.lineEnd < lineCoord ? lineCoord - line.lineEnd : null));
  const after = nearestRow(lines, (line) => (line.lineStart > lineCoord ? line.lineStart - lineCoord : null));
  const beforeEdge = Math.max(...before.map((line) => line.lineEnd));
  const afterEdge = Math.min(...after.map((line) => line.lineStart));
  const row = after.length === 0 || (before.length > 0 && lineCoord <= (beforeEdge + afterEdge) / 2) ? before : after;

  return nearestOnCrossAxis(row, crossCoord);
};

/**
 * The line nearest by `distance` (`null` = not a candidate), together with the
 * lines beside it — the other columns or cells of the same row.
 */
const nearestRow = (lines: LineBounds[], distance: (line: LineBounds) => number | null): LineBounds[] => {
  const nearest = findNearest(lines, distance);

  if (nearest === null) {
    return [];
  }

  return lines.filter(
    (line) => distance(line) !== null && line.lineStart <= nearest.lineEnd && line.lineEnd >= nearest.lineStart,
  );
};

interface LineChar {
  glyph: ScreenRunGlyph;
  index: number;
}

/**
 * The character in `line` whose cross-axis extent contains `crossCoord`, or the
 * nearest one when the pointer is between characters.
 */
const charAcrossFrom = (geo: ScreenPageGeometry, line: LineBounds, crossCoord: number, rotated: boolean): number => {
  const chars: LineChar[] = geo.runs
    .filter((run) => run.charStart >= line.charStart && run.charStart <= line.charEnd)
    .flatMap((run) => run.glyphs.map((glyph, i) => ({ glyph, index: run.charStart + i })));

  const nearest = findNearest(chars, ({ glyph }) => {
    if (hasGlyphFlag(glyph.flags, GLYPH_FLAG_EMPTY)) {
      return null;
    }

    return rotated
      ? distanceToExtent(crossCoord, glyph.y, glyph.y + glyph.height)
      : distanceToExtent(crossCoord, glyph.x, glyph.x + glyph.width);
  });

  return nearest === null ? line.charEnd : nearest.index;
};

/** The line whose cross-axis extent is nearest `crossCoord`, or `null` when there are none. */
const nearestOnCrossAxis = (lines: LineBounds[], crossCoord: number): LineBounds | null =>
  findNearest(lines, (line) => distanceToExtent(crossCoord, line.crossStart, line.crossEnd));

interface Scored<T> {
  item: T;
  distance: number;
}

/** The item with the smallest `distance`, skipping items scored `null`. The first one wins ties. */
const findNearest = <T>(items: T[], distance: (item: T) => number | null): T | null => {
  const nearest = items.reduce<Scored<T> | null>((best, item) => {
    const itemDistance = distance(item);

    return itemDistance !== null && (best === null || itemDistance < best.distance)
      ? { item, distance: itemDistance }
      : best;
  }, null);

  return nearest === null ? null : nearest.item;
};

/** Distance from `coord` to the extent `[start, end]`, or 0 inside it. */
const distanceToExtent = (coord: number, start: number, end: number): number => Math.max(start - coord, coord - end, 0);

/**
 * A visual line, or one side of one: runs that share the same extent on the
 * grouping axis (Y for horizontal text, X for rotated text) and that are not
 * separated by a gutter-sized gap on the cross axis.
 */
interface LineBounds {
  /** Start of the line on the grouping axis (Y top or X left). */
  lineStart: number;
  /** End of the line on the grouping axis (Y bottom or X right). */
  lineEnd: number;
  /** Start of the line on the cross axis (X left or Y top). */
  crossStart: number;
  /** End of the line on the cross axis (X right or Y bottom). */
  crossEnd: number;
  charStart: number;
  charEnd: number;
  /** Which way the line runs: the rotation of its runs. */
  rotation: Rotation | undefined;
}

/**
 * Group runs into visual lines based on overlap on the grouping axis, splitting
 * a line wherever a gutter-sized gap separates its runs on the cross axis, then
 * sort by ascending lineStart (spatial order).
 *
 * For horizontal text (rotation 0/2): groups by Y overlap.
 * For vertical text (rotation 1/3): groups by X overlap.
 * Each run uses its own rotation, and runs turned different ways never share a line.
 *
 * The split keeps side-by-side content apart when runs arrive in row-major
 * order — flattened forms and tables — where the cells of a row are consecutive.
 */
const collectLines = (geo: ScreenPageGeometry): LineBounds[] => {
  const lines: LineBounds[] = [];
  let current: LineBounds | null = null;

  for (const run of geo.runs) {
    if (run.glyphs.length === 0) {
      continue;
    }

    if (run.rect.width === 0 && run.rect.height === 0) {
      continue;
    }

    const rotation = run.rotation ?? geo.pageRotation;
    const rotated = isVertical(rotation);
    const linePos = rotated ? run.rect.x : run.rect.y;
    const lineSize = rotated ? run.rect.width : run.rect.height;
    const crossPos = rotated ? run.rect.y : run.rect.x;
    const crossSize = rotated ? run.rect.height : run.rect.width;
    const runCharEnd = run.charStart + run.glyphs.length - 1;

    if (current === null) {
      current = {
        lineStart: linePos,
        lineEnd: linePos + lineSize,
        crossStart: crossPos,
        crossEnd: crossPos + crossSize,
        charStart: run.charStart,
        charEnd: runCharEnd,
        rotation,
      };
      continue;
    }

    const overlapStart = Math.max(current.lineStart, linePos);
    const overlapEnd = Math.min(current.lineEnd, linePos + lineSize);
    const overlap = Math.max(0, overlapEnd - overlapStart);
    const union = Math.max(current.lineEnd, linePos + lineSize) - Math.min(current.lineStart, linePos);
    const crossGap = Math.max(crossPos - current.crossEnd, current.crossStart - (crossPos + crossSize), 0);
    const maxCrossGap = Math.max(lineSize, current.lineEnd - current.lineStart) * LINE_SPLIT_GAP_FACTOR;
    const sameLine =
      current.rotation === rotation &&
      union > 0 &&
      overlap / union >= LINE_OVERLAP_THRESHOLD &&
      crossGap <= maxCrossGap;

    if (sameLine) {
      current.lineStart = Math.min(current.lineStart, linePos);
      current.lineEnd = Math.max(current.lineEnd, linePos + lineSize);
      current.crossStart = Math.min(current.crossStart, crossPos);
      current.crossEnd = Math.max(current.crossEnd, crossPos + crossSize);
      current.charEnd = Math.max(current.charEnd, runCharEnd);
    } else {
      lines.push(current);
      current = {
        lineStart: linePos,
        lineEnd: linePos + lineSize,
        crossStart: crossPos,
        crossEnd: crossPos + crossSize,
        charStart: run.charStart,
        charEnd: runCharEnd,
        rotation,
      };
    }
  }

  if (current !== null) {
    lines.push(current);
  }

  // Sort by lineStart so spatial-order assumptions in snapToNearest hold.
  // Content-stream order may not match spatial order (e.g. /Rotate 90 pages
  // have columns in right-to-left reading order = descending X). The sort is
  // stable, so segments of one line keep their reading order.
  lines.sort((a, b) => a.lineStart - b.lineStart);

  return lines;
};

// ---------------------------------------------------------------------------
// Coordinate mapping
// ---------------------------------------------------------------------------

/**
 * Map screen-space coordinates (relative to the rotated bounding box)
 * back to the untransformed glyph coordinate system.
 *
 * The CSS transforms (with transformOrigin '0 0') produce these mappings
 * from untransformed (gx, gy) → screen AABB (sx, sy):
 *
 *   rotation 0: sx = gx,                sy = gy
 *   rotation 1: sx = baseHeight - gy,   sy = gx
 *   rotation 2: sx = baseWidth - gx,    sy = baseHeight - gy
 *   rotation 3: sx = gy,                sy = baseWidth - gx
 *
 * Inverting:
 *   rotation 0: gx = sx,                gy = sy
 *   rotation 1: gx = sy,                gy = baseHeight - sx
 *   rotation 2: gx = baseWidth - sx,    gy = baseHeight - sy
 *   rotation 3: gx = baseWidth - sy,    gy = sx
 */
export const screenToGlyph = (
  sx: number,
  sy: number,
  rotation: Rotation,
  baseWidth: number,
  baseHeight: number,
): { x: number; y: number } => {
  switch (rotation) {
    case 0:
      return { x: sx, y: sy };
    case 1:
      return { x: sy, y: baseHeight - sx };
    case 2:
      return { x: baseWidth - sx, y: baseHeight - sy };
    case 3:
      return { x: baseWidth - sy, y: sx };
    default:
      return { x: sx, y: sy };
  }
};
