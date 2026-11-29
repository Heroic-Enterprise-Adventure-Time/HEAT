import { describe, expect, it } from 'vitest';

import { PACKED_AREAS } from './sprite-sets';
import { isSetOf } from './sprite-sheet';

describe('isSetOf', () => {
  it("reads a set path's kind from the area PACKED_AREAS maps its first segment to", () => {
    for (const [area, areaKind] of Object.entries(PACKED_AREAS)) {
      for (const kind of Object.values(PACKED_AREAS)) {
        expect(isSetOf(`${area}/x-01` as `heroes/${string}`, kind), `${area} as ${kind}`).toBe(areaKind === kind);
      }
    }
  });
});
