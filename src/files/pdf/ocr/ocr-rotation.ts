import { type Rotation, rotateRect } from '@embedpdf/models';
import type { NormalizedRect } from '@/files/pdf/highlights/types';

export const isSideways = (rotation: Rotation): boolean => rotation === 1 || rotation === 3;

/**
 * Where a rect on the upright image ends up on the image as displayed, which is the upright
 * image turned `rotation` clockwise quarter turns. Defaults to rects in fractions (0–1).
 */
export const toDisplayedRect = (
  { x, y, width, height }: NormalizedRect,
  rotation: Rotation,
  uprightWidth = 1,
  uprightHeight = 1,
): NormalizedRect => {
  const { origin, size } = rotateRect(
    { width: uprightWidth, height: uprightHeight },
    { origin: { x, y }, size: { width, height } },
    rotation,
  );

  return { x: origin.x, y: origin.y, width: size.width, height: size.height };
};
