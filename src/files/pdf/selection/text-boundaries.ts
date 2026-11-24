import type { Rotation } from '@embedpdf/models';
import type { PageSelectionRange, ScreenPageGeometry, ScreenRun } from '@/files/pdf/selection/types';
import { GLYPH_FLAG_CLUSTER, GLYPH_FLAG_EMPTY, GLYPH_FLAG_SPACE, hasGlyphFlag } from '@/files/pdf/selection/types';

/**
 * Minimum vertical overlap ratio (0–1) for two runs to be considered on the
 * same visual line. Matches EmbedPDF's `VERTICAL_OVERLAP_THRESHOLD_LINE`.
 *
 * Using a ratio instead of a fixed pixel tolerance makes the check
 * scale-independent — it works correctly regardless of zoom level or font size.
 */
const VERTICAL_OVERLAP_THRESHOLD_LINE = 0.5;

// ── Run / glyph resolution ───────────────────────────────────────────────

/**
 * Resolve a global character index to the run and local offset within that
 * run.  Mirrors EmbedPDF's `resolveCharIndex`.
 */
const resolveCharIndex = (geo: ScreenPageGeometry, charIndex: number): { runIdx: number; localIdx: number } | null => {
  for (let r = 0; r < geo.runs.length; r++) {
    const run = geo.runs[r];

    if (run === undefined) {
      continue;
    }

    const localIdx = charIndex - run.charStart;

    if (localIdx >= 0 && localIdx < run.glyphs.length) {
      return { runIdx: r, localIdx };
    }
  }

  return null;
};

interface CharRun {
  charStart: number;
  glyphs: readonly unknown[];
}

interface CharRunGeometry {
  runs: readonly CharRun[];
}

/** Total number of characters across all runs in a page geometry, in engine or screen coordinates. */
export const getTotalCharCount = (geo: CharRunGeometry | undefined): number => {
  const lastRun = geo?.runs.at(-1);

  return lastRun === undefined ? 0 : lastRun.charStart + lastRun.glyphs.length;
};

// ── Vertical overlap helpers ─────────────────────────────────────────────

/**
 * Check whether two run extents overlap vertically enough to be considered
 * on the same visual line.  Uses the IoU-style ratio from EmbedPDF.
 */
const runsOverlapVertically = (top1: number, bottom1: number, top2: number, bottom2: number): boolean => {
  const unionHeight = Math.max(bottom1, bottom2) - Math.min(top1, top2);
  const intersectHeight = Math.max(0, Math.min(bottom1, bottom2) - Math.max(top1, top2));

  if (unionHeight === 0) {
    return false;
  }

  return intersectHeight / unionHeight >= VERTICAL_OVERLAP_THRESHOLD_LINE;
};

const isZeroSizeRun = (run: ScreenRun): boolean => run.rect.width === 0 && run.rect.height === 0;

// ── Word boundary helpers ────────────────────────────────────────────────

/**
 * Check if a glyph acts as a word boundary (space or empty) based solely on
 * the glyph flag. Used as the fallback when page text is unavailable.
 */
const isGlyphWordBoundary = (flags: number): boolean =>
  hasGlyphFlag(flags, GLYPH_FLAG_SPACE) || hasGlyphFlag(flags, GLYPH_FLAG_EMPTY);

/**
 * Check whether a character is a "word" character — a letter, digit, or
 * underscore — matching the `\w` class from Unicode-aware regular expressions.
 *
 * When `pageText` is available this gives us proper word boundaries that
 * exclude punctuation (commas, periods, quotes, etc.) from the selected word,
 * matching Chrome's behaviour.
 *
 * Uses Unicode property escapes (`\p{L}` for letters, `\p{N}` for numbers)
 * so that characters from all scripts (æøå, àçñ, Cyrillic, CJK, etc.) are
 * correctly treated as word characters.
 */
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

const isWordChar = (ch: string): boolean => WORD_CHAR_RE.test(ch);

/**
 * Determine whether the character at `idx` is a word boundary.
 *
 * Strategy:
 *  1. If `pageText` is available, classify the actual character: anything
 *     that is not a word character (`\w`) is a boundary.
 *  2. Otherwise fall back to glyph flags (space / empty).
 */
const isWordBoundaryAt = (geo: ScreenPageGeometry, idx: number): boolean => {
  // Prefer character-level classification when page text is available.
  if (geo.pageText !== undefined) {
    const ch = geo.pageText[idx];

    if (ch !== undefined) {
      return !isWordChar(ch) && !isWordCluster(geo, geo.pageText, idx);
    }
  }

  // Fallback: use glyph flags.
  const resolved = resolveCharIndex(geo, idx);

  if (resolved === null) {
    return true;
  }

  const glyph = geo.runs[resolved.runIdx]?.glyphs[resolved.localIdx];

  return glyph === undefined || isGlyphWordBoundary(glyph.flags);
};

/**
 * Whether the code unit at `idx` belongs to a grapheme cluster that starts with
 * a word character — a letter outside the BMP, or a letter with combining marks.
 */
const isWordCluster = (geo: ScreenPageGeometry, pageText: string, idx: number): boolean => {
  if (isClusterContinuation(geo, idx)) {
    return idx > 0 && !isWordBoundaryAt(geo, idx - 1);
  }

  const codePoint = pageText.codePointAt(idx);

  return codePoint !== undefined && isWordChar(String.fromCodePoint(codePoint));
};

const isClusterContinuation = (geo: ScreenPageGeometry, idx: number): boolean => {
  const resolved = resolveCharIndex(geo, idx);
  const glyph = resolved === null ? undefined : geo.runs[resolved.runIdx]?.glyphs[resolved.localIdx];

  return glyph !== undefined && hasGlyphFlag(glyph.flags, GLYPH_FLAG_CLUSTER);
};

/** Widen a range so it never splits a grapheme cluster. */
export const expandToClusters = (geo: ScreenPageGeometry, range: PageSelectionRange): PageSelectionRange => ({
  ...range,
  startCharIndex: clusterStart(geo, range.startCharIndex),
  endCharIndex: clusterEnd(geo, range.endCharIndex),
});

const clusterStart = (geo: ScreenPageGeometry, idx: number): number =>
  idx > 0 && isClusterContinuation(geo, idx) ? clusterStart(geo, idx - 1) : idx;

const clusterEnd = (geo: ScreenPageGeometry, idx: number): number =>
  isClusterContinuation(geo, idx + 1) ? clusterEnd(geo, idx + 1) : idx;

// ── Word boundary expansion ──────────────────────────────────────────────

/**
 * Expand a character index to the word surrounding it.
 *
 * Walks backward and forward from `charIndex` within the page geometry
 * until a word boundary is encountered. When `pageText` is available on the
 * geometry, boundaries are determined by Unicode character classification
 * (letters/digits vs punctuation/spaces), matching Chrome's behaviour.
 * Otherwise falls back to glyph flags (space / empty).
 *
 * Adapted from EmbedPDF's `expandToWordBoundary` with added punctuation
 * awareness inspired by PDFium's `CFDE_TextEditEngine::BoundsForWordAt`.
 *
 * @returns `{ from, to }` inclusive indices, or null if charIndex is invalid.
 */
export const expandToWordBoundary = (
  geo: ScreenPageGeometry | undefined,
  charIndex: number,
): { from: number; to: number } | null => {
  if (geo === undefined) {
    return null;
  }

  const resolved = resolveCharIndex(geo, charIndex);

  if (resolved === null) {
    return null;
  }

  const totalChars = getTotalCharCount(geo);

  if (totalChars === 0) {
    return null;
  }

  // If the clicked character is itself a boundary (punctuation / space),
  // select just that single character — matching Chrome's behaviour.
  if (isWordBoundaryAt(geo, charIndex)) {
    return { from: charIndex, to: charIndex };
  }

  // Walk backward
  let from = charIndex;

  while (from > 0) {
    if (isWordBoundaryAt(geo, from - 1)) {
      break;
    }

    from--;
  }

  // Walk forward
  let to = charIndex;

  while (to < totalChars - 1) {
    if (isWordBoundaryAt(geo, to + 1)) {
      break;
    }

    to++;
  }

  return { from, to };
};

// ── Line boundary expansion ──────────────────────────────────────────────

/**
 * Expand a character index to the full visual line (row) it belongs to.
 *
 * Finds all runs whose vertical extent overlaps with the run containing
 * `charIndex`, then returns the first-to-last character span across those
 * runs.
 *
 * Adapted from EmbedPDF's `expandToLineBoundary`.
 *
 * @returns `{ from, to }` inclusive indices, or null if charIndex is invalid.
 */
export const expandToLineBoundary = (
  geo: ScreenPageGeometry | undefined,
  charIndex: number,
): { from: number; to: number } | null => {
  if (geo === undefined) {
    return null;
  }

  const resolved = resolveCharIndex(geo, charIndex);

  if (resolved === null) {
    return null;
  }

  const anchorRun = geo.runs[resolved.runIdx];

  if (anchorRun === undefined) {
    return null;
  }

  // For pages with inherent /Rotate 90°/270°, and sideways OCR text, lines are
  // vertical columns — use X overlap instead of Y overlap.
  const rotation = getLineRotation(geo, anchorRun);
  const anchor: LineAnchor = { ...runLineExtent(anchorRun, rotation), rotation };

  let from = anchorRun.charStart;
  let to = anchorRun.charStart + anchorRun.glyphs.length - 1;

  from = expandBackward(geo, resolved.runIdx, anchor, from);
  to = expandForward(geo, resolved.runIdx, anchor, to);

  return { from, to };
};

interface LineAnchor {
  start: number;
  end: number;
  rotation: Rotation | undefined;
}

/** Which way the run's line runs. */
const getLineRotation = (geo: ScreenPageGeometry, run: ScreenRun): Rotation | undefined =>
  run.rotation ?? geo.pageRotation;

/** Get the line-axis extent of a run (Y for horizontal text, X for rotated). */
const runLineExtent = (run: ScreenRun, pageRotation: Rotation | undefined): { start: number; end: number } => {
  const rotated = pageRotation === 1 || pageRotation === 3;

  return rotated
    ? { start: run.rect.x, end: run.rect.x + run.rect.width }
    : { start: run.rect.y, end: run.rect.y + run.rect.height };
};

const expandBackward = (geo: ScreenPageGeometry, runIdx: number, anchor: LineAnchor, initialFrom: number): number => {
  let from = initialFrom;

  for (let r = runIdx - 1; r >= 0; r--) {
    const run = geo.runs[r];

    if (run === undefined || isZeroSizeRun(run)) {
      continue;
    }

    if (getLineRotation(geo, run) !== anchor.rotation) {
      break;
    }

    const extent = runLineExtent(run, anchor.rotation);

    if (!runsOverlapVertically(extent.start, extent.end, anchor.start, anchor.end)) {
      break;
    }

    from = run.charStart;
  }

  return from;
};

const expandForward = (geo: ScreenPageGeometry, runIdx: number, anchor: LineAnchor, initialTo: number): number => {
  let to = initialTo;

  for (let r = runIdx + 1; r < geo.runs.length; r++) {
    const run = geo.runs[r];

    if (run === undefined || isZeroSizeRun(run)) {
      continue;
    }

    if (getLineRotation(geo, run) !== anchor.rotation) {
      break;
    }

    const extent = runLineExtent(run, anchor.rotation);

    if (!runsOverlapVertically(extent.start, extent.end, anchor.start, anchor.end)) {
      break;
    }

    to = run.charStart + run.glyphs.length - 1;
  }

  return to;
};
