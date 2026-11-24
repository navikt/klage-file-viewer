import { Rotation } from '@embedpdf/models';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFileViewerConfig } from '@/context';
import { getStorageKey } from '@/lib/storage-key';

const FEATURE = 'rotation';

/** The rotation one more quarter turn counter-clockwise. */
const COUNTER_CLOCKWISE: Record<Rotation, Rotation> = {
  [Rotation.Degree0]: Rotation.Degree270,
  [Rotation.Degree90]: Rotation.Degree0,
  [Rotation.Degree180]: Rotation.Degree90,
  [Rotation.Degree270]: Rotation.Degree180,
};

/** The rotation that turns text turned this way upright. */
const UPRIGHT: Record<Rotation, Rotation> = {
  [Rotation.Degree0]: Rotation.Degree0,
  [Rotation.Degree90]: Rotation.Degree270,
  [Rotation.Degree180]: Rotation.Degree180,
  [Rotation.Degree270]: Rotation.Degree90,
};

const NO_ROTATIONS: ReadonlyMap<number, Rotation> = new Map();

interface UsePersistedRotationsResult {
  /** Clockwise rotation per page index. Pages left out are not rotated. */
  rotations: ReadonlyMap<number, Rotation>;
  /** Turns the page a quarter turn counter-clockwise. */
  handleRotate: (pageIndex: number) => void;
}

/**
 * Per-page rotation, persisted to localStorage per file URL and page index.
 * Unless automatic rotation is turned off, pages the user has not rotated are turned so their text
 * is upright, from `textRotations`: how far the text on each page is turned clockwise.
 */
export const usePersistedRotations = (
  url: string,
  pageCount: number,
  textRotations: ReadonlyMap<number, Rotation>,
): UsePersistedRotationsResult => {
  const { autoRotate } = useFileViewerConfig();
  const [stored, setStored] = useState(() => readRotations(url, pageCount));

  useEffect(() => {
    if (pageCount > 0) {
      setStored(readRotations(url, pageCount));
    }
  }, [url, pageCount]);

  const rotations = useMemo(
    () => getShownRotations(stored, autoRotate ? textRotations : NO_ROTATIONS),
    [stored, autoRotate, textRotations],
  );

  const handleRotate = useCallback(
    (pageIndex: number) => {
      const rotation = COUNTER_CLOCKWISE[rotations.get(pageIndex) ?? Rotation.Degree0];
      storeRotation(getStorageKey(FEATURE, url, pageIndex.toString(10)), rotation);
      setStored((current) => new Map(current).set(pageIndex, rotation));
    },
    [url, rotations],
  );

  return { rotations, handleRotate };
};

/** The stored rotation of each page, or else the rotation that turns its text upright. */
export const getShownRotations = (
  stored: ReadonlyMap<number, Rotation>,
  textRotations: ReadonlyMap<number, Rotation>,
): Map<number, Rotation> => {
  const upright = [...textRotations].map(([pageIndex, rotation]): [number, Rotation] => [pageIndex, UPRIGHT[rotation]]);

  return new Map([...upright, ...stored]);
};

const isValidRotation = (value: number): value is Rotation => Object.hasOwn(Rotation, value);

/** Rotations the user has chosen, including turning a page back to no rotation. */
const readRotations = (url: string, pageCount: number): Map<number, Rotation> => {
  const rotations = new Map<number, Rotation>();

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const rotation = readRotation(getStorageKey(FEATURE, url, pageIndex.toString(10)));

    if (rotation !== null) {
      rotations.set(pageIndex, rotation);
    }
  }

  return rotations;
};

const readRotation = (key: string): Rotation | null => {
  try {
    const raw = localStorage.getItem(key);

    if (raw === null) {
      return null;
    }

    const parsed = Number.parseInt(raw, 10);

    return isValidRotation(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const storeRotation = (key: string, rotation: Rotation): void => {
  try {
    localStorage.setItem(key, rotation.toString(10));
  } catch {
    // Ignore storage errors (e.g. quota exceeded, localStorage unavailable).
  }
};
