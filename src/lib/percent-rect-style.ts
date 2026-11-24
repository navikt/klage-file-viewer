import type { CSSProperties } from 'react';
import type { NormalizedRect } from '@/files/pdf/highlights/types';

/** Position a rect given in fractions of the page, as percentages of the page element. */
export const toPercentRectStyle = ({ x, y, width, height }: NormalizedRect): CSSProperties => ({
  left: toPercent(x),
  top: toPercent(y),
  width: toPercent(width),
  height: toPercent(height),
});

const toPercent = (fraction: number): string => `${(fraction * 100).toString(10)}%`;
