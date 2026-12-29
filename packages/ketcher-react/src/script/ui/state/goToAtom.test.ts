import { Atom, Bond, Struct, Vec2 } from 'ketcher-core';
import { getNextAtomId } from './goToAtom';

const LEFT = new Vec2(-1, 0);
const RIGHT = new Vec2(1, 0);
const UP = new Vec2(0, -1);
const DOWN = new Vec2(0, 1);

describe('getNextAtomId', () => {
  const struct = new Struct();
  [
    [0, 0],
    [0.866, 0.5],
    [1.732, 0],
    [0.866, 1.5],
  ].forEach(([x, y]) =>
    struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, y) })),
  );
  [
    [0, 1],
    [1, 2],
    [1, 3],
  ].forEach(([begin, end]) =>
    struct.bonds.add(new Bond({ begin, end, type: Bond.PATTERN.TYPE.SINGLE })),
  );

  it.each([
    [{ atoms: 0 }, RIGHT, 1],
    [{ atoms: 1 }, DOWN, 3],
    [{ atoms: 3 }, UP, 1],
    [{ atoms: 1 }, RIGHT, 2],
    [{ atoms: 2 }, LEFT, 1],
    // The left one of two that lie as much upward
    [{ atoms: 1 }, UP, 0],
    [{ atoms: 0 }, LEFT, null],
    [{ bonds: 0 }, RIGHT, 1],
    [{ bonds: 0 }, LEFT, 0],
    [{ sgroups: 0 }, LEFT, null],
  ])('goes from %j', (from, direction, expected) => {
    expect(
      getNextAtomId(struct, from as Record<string, number>, direction),
    ).toBe(expected);
  });
});
