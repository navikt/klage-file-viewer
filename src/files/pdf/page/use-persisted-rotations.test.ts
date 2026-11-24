import { describe, expect, it } from 'bun:test';
import { Rotation } from '@embedpdf/models';
import { getShownRotations } from '@/files/pdf/page/use-persisted-rotations';

describe('getShownRotations', () => {
  it('turns pages the opposite way of their text, so the text is upright', () => {
    const textRotations = new Map([
      [0, Rotation.Degree90],
      [1, Rotation.Degree180],
      [2, Rotation.Degree270],
    ]);

    expect(getShownRotations(new Map(), textRotations)).toEqual(
      new Map([
        [0, Rotation.Degree270],
        [1, Rotation.Degree180],
        [2, Rotation.Degree90],
      ]),
    );
  });

  it('uses the stored rotation over the text rotation, even when it is no rotation', () => {
    const stored = new Map([
      [0, Rotation.Degree0],
      [1, Rotation.Degree180],
    ]);
    const textRotations = new Map([
      [0, Rotation.Degree90],
      [2, Rotation.Degree90],
    ]);

    expect(getShownRotations(stored, textRotations)).toEqual(
      new Map([
        [0, Rotation.Degree0],
        [1, Rotation.Degree180],
        [2, Rotation.Degree270],
      ]),
    );
  });
});
