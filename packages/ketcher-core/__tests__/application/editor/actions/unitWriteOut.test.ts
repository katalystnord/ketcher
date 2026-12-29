import {
  fromBondStraightening,
  fromUnitWriteOut,
  getUnitProblem,
  MAX_WRITTEN_UNITS,
} from 'application/editor/actions';
import { Render, ReStruct } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import { Atom, Bond, SGroup, Struct, Vec2 } from 'domain/entities';

/** A zigzag with these labels, from left to right. */
function createChain(labels: string[]): Struct {
  const struct = new Struct();
  labels.forEach((label, index) => {
    const pp = new Vec2(index * 0.866, (index % 2) * 0.5);
    struct.atoms.add(new Atom({ label, pp }));
    if (index > 0) addBond(struct, index - 1, index);
  });
  return struct;
}

function addBond(struct: Struct, begin: number, end: number, stereo = 0) {
  const type = Bond.PATTERN.TYPE.SINGLE;
  return struct.bonds.add(new Bond({ begin, end, type, stereo }));
}

function addGroup(struct: Struct, type: string, atoms: number[], data = {}) {
  const sgroup = new SGroup(type);
  Object.assign(sgroup.data, data);
  sgroup.id = struct.sgroups.add(sgroup);
  atoms.forEach((atomId) => struct.atomAddToSGroup(sgroup.id, atomId));
  struct.sGroupForest.insert(sgroup);
  return sgroup.id;
}

const addUnit = (struct: Struct, atoms: number[], connectivity = 'ht') =>
  addGroup(struct, SGroup.TYPES.SRU, atoms, {
    subscript: 'n',
    brackets: 'parenthetic',
    connectivity,
  });

function createRestruct(struct: Struct): ReStruct {
  struct.initHalfBonds();
  struct.initNeighbors();
  struct.markFragments();
  const options = { scale: 40, width: 100, height: 100 };
  const render = new Render(
    document as unknown as HTMLElement,
    options as unknown as RenderOptions,
  );
  return new ReStruct(struct, render);
}

/** The labels from the first atom on, along a chain without branches. */
function readChain({ atoms, bonds }: Struct): string {
  let text = '';
  let previous: number | undefined;
  let current: number | undefined = 0;
  while (current !== undefined) {
    text += atoms.get(current)?.label;
    const near = [...bonds.values()].flatMap(({ begin, end }) => {
      if (begin === current) return [end];
      return end === current ? [begin] : [];
    });
    const next = near.find((id) => id !== previous);
    [previous, current] = [current, next];
  }
  return text;
}

/** Bonds as long as before, no two atoms in one place, and straight on. */
function expectNeat({ atoms, bonds }: Struct) {
  const positions = [...atoms.values()].map(({ pp }) => pp);
  bonds.forEach(({ begin, end }) => {
    const [a, b] = [begin, end].map((id) => atoms.get(id)?.pp as Vec2);
    expect(Vec2.dist(a, b)).toBeCloseTo(1, 2);
  });
  positions.forEach((a, index) =>
    positions
      .slice(0, index)
      .forEach((b) => expect(Vec2.dist(a, b)).toBeGreaterThan(0.9)),
  );
  const heights = positions.map(({ y }) => y);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.51);
}

/** All that matters, by id: undo may put things back in another order. */
function serialize({ atoms, bonds, sgroups }: Struct) {
  const list = <T>(items: Map<number, T>, describeItem: (item: T) => unknown) =>
    [...items]
      .sort(([a], [b]) => a - b)
      .map(([id, item]) => [id, describeItem(item)]);
  return {
    atoms: list(atoms, ({ label, aam, fragment, sgs, pp }) => [
      label,
      aam,
      fragment,
      [...sgs].length,
      pp.x.toFixed(6),
      pp.y.toFixed(6),
    ]),
    bonds: list(bonds, ({ begin, end, type, stereo }) => [
      begin,
      end,
      type,
      stereo,
    ]),
    sgroups: list(sgroups, ({ type, data, atoms: ids }) => [
      type,
      { ...data },
      [...ids].sort((a, b) => a - b),
    ]),
  };
}

/** N-C(F)-O with a unit of C and F */
function createChiral() {
  const struct = createChain(['N', 'C', 'O']);
  const side = struct.atoms.add(
    new Atom({ label: 'F', pp: new Vec2(0.866, 1.5) }),
  );
  addBond(struct, 1, side);
  return { struct, unitId: addUnit(struct, [1, side]) };
}

/** The hand of each stereocenter: along the chain, then its F */
function getHands({ atoms, bonds }: Struct): boolean[] {
  const all = [...bonds.values()];
  return all
    .filter(({ stereo }) => stereo !== Bond.PATTERN.STEREO.NONE)
    .map(({ begin: center, stereo }) => {
      const near = all
        .filter(({ begin, end }) => [begin, end].includes(center))
        .map(({ begin, end }) => atoms.get(begin === center ? end : begin)!);
      const [p, q] = near
        .filter(({ label }) => label !== 'F')
        .map(({ pp }) => pp)
        .sort((a, b) => a.x - b.x);
      const r = near.find(({ label }) => label === 'F')!.pp;
      const isClockwise = Vec2.cross(q.sub(p), r.sub(p)) > 0;
      return isClockwise === (stereo === Bond.PATTERN.STEREO.UP);
    });
}

describe('fromUnitWriteOut', () => {
  it.each([
    [['F', 'C', 'O', 'Cl'], [1, 2], 'ht', 4, 'FCOCOCOCOCl'],
    [['F', 'C', 'Cl'], [1], 'ht', 5, 'FCCCCCCl'],
    [['F', 'C', 'C', 'O', 'Cl'], [1, 2, 3], 'ht', 3, 'FCCOCCOCCOCl'],
    [['F', 'C', 'C', 'O', 'Cl'], [1, 2, 3], 'ht', 2, 'FCCOCCOCl'],
    [['F', 'C', 'O', 'Cl'], [1, 2], 'hh', 2, 'FCOOCCl'],
    [['F', 'C', 'O', 'Cl'], [1, 2], 'hh', 3, 'FCOOCCOCl'],
    [['F', 'C', 'O', 'Cl'], [1, 2], 'hh', 4, 'FCOOCCOOCCl'],
    [['F', 'C', 'O', 'Cl'], [1, 2], 'ht', 1, 'FCOCl'],
  ])(
    'writes %j with unit %j (%s) out %i times',
    (labels, atoms, connectivity, count, expected) => {
      const struct = createChain(labels);
      const unitId = addUnit(struct, atoms, connectivity);
      const restruct = createRestruct(struct);
      const before = serialize(struct);

      const undo = fromUnitWriteOut(restruct, unitId, count);
      expect(readChain(struct)).toBe(expected);
      expect(struct.sgroups.size).toBe(0);
      expectNeat(struct);
      const after = serialize(struct);

      const redo = undo.perform(restruct);
      expect(serialize(struct)).toEqual(before);
      const undoAgain = redo.perform(restruct);
      expect(serialize(struct)).toEqual(after);
      undoAgain.perform(restruct);
      expect(serialize(struct)).toEqual(before);
    },
  );

  it('keeps the molecule the same where a unit is mirrored', () => {
    const struct = createChain(['N', 'C', 'O']);
    const side = struct.atoms.add(
      new Atom({ label: 'F', pp: new Vec2(0.866, 1.5) }),
    );
    addBond(struct, 1, side, Bond.PATTERN.STEREO.UP);
    const unitId = addUnit(struct, [1, side]);
    fromUnitWriteOut(createRestruct(struct), unitId, 2);

    const wedges = [...struct.bonds.values()]
      .filter(({ stereo }) => stereo !== Bond.PATTERN.STEREO.NONE)
      .map(({ begin, end, stereo }) => [
        stereo,
        struct.atoms.get(end)!.pp.y > struct.atoms.get(begin)!.pp.y,
      ]);
    // It points the other way up, and to the other side.
    expect(wedges).toEqual([
      [Bond.PATTERN.STEREO.UP, true],
      [Bond.PATTERN.STEREO.DOWN, false],
    ]);
  });

  it.each([
    ['after the unit', 1, 1, 2],
    ['before the unit', 0, 1, 0],
    ['in the unit', 2, 1, 3],
  ])('keeps the hand of stereocenters, wedge %s', (_, bondId, begin, end) => {
    [1, 2, 3, 4, 5].forEach((count) => {
      const { struct, unitId } = createChiral();
      const stereo = Bond.PATTERN.STEREO.UP;
      Object.assign(struct.bonds.get(bondId)!, { begin, end, stereo });
      const [hand] = getHands(struct);
      fromUnitWriteOut(createRestruct(struct), unitId, count);
      expect(getHands(struct)).toEqual(Array(count).fill(hand));
    });
  });

  it('does not copy a wedge from outside', () => {
    const struct = createChain(['N', 'C', 'C', 'C', 'Br']);
    const stereo = Bond.PATTERN.STEREO.UP;
    Object.assign(struct.bonds.get(2)!, { begin: 3, end: 2, stereo });
    const unitId = addUnit(struct, [1, 2]);
    fromUnitWriteOut(createRestruct(struct), unitId, 3);
    const wedges = [...struct.bonds.values()].filter((bond) => bond.stereo);
    expect(wedges.map(({ begin }) => begin)).toEqual([3]);
  });

  it('does not put two wedges on one bond', () => {
    const { struct, unitId } = createChiral();
    const { UP, DOWN } = Bond.PATTERN.STEREO;
    Object.assign(struct.bonds.get(1)!, { stereo: UP });
    Object.assign(struct.bonds.get(0)!, { begin: 1, end: 0, stereo: DOWN });
    expect(getUnitProblem(struct, unitId)).toBeNull();
    expect(getUnitProblem(struct, unitId, 2)).toBe('wedges');
  });

  it('takes other groups along', () => {
    const struct = createChain(['F', 'C', 'O', 'C', 'Cl']);
    addGroup(struct, SGroup.TYPES.SUP, [2], { name: 'x', expanded: true });
    addGroup(struct, SGroup.TYPES.GEN, [1, 2, 3], { expanded: true });
    struct.atoms.get(1)!.aam = 7;
    const unitId = addUnit(struct, [1, 2]);
    const restruct = createRestruct(struct);
    const before = serialize(struct);

    const undo = fromUnitWriteOut(restruct, unitId, 3);
    const groups = [...struct.sgroups.values()].map(({ type, atoms }) => [
      type,
      atoms.length,
    ]);
    expect(groups).toEqual([
      ['SUP', 1],
      ['GEN', 7],
      ['SUP', 1],
      ['SUP', 1],
    ]);
    const mapped = [...struct.atoms.values()].filter(({ aam }) => aam === 7);
    expect(mapped).toHaveLength(1);
    undo.perform(restruct);
    expect(serialize(struct)).toEqual(before);
  });

  it('says why a unit cannot be written out', () => {
    const labels = ['C', 'C', 'C', 'C'];
    const ring = createChain(labels);
    addBond(ring, 0, 3);
    expect(getUnitProblem(ring, addUnit(ring, [1, 2]))).toBe('ring');

    const different = createChain(labels);
    Object.assign(different.bonds.get(0)!, { type: Bond.PATTERN.TYPE.DOUBLE });
    expect(getUnitProblem(different, addUnit(different, [1, 2]))).toBe(
      'differentBonds',
    );

    const struct = createChain(labels);
    expect(getUnitProblem(struct, addUnit(struct, [1, 2], 'eu'))).toBe(
      'unknownOrder',
    );
    expect(getUnitProblem(struct, addUnit(struct, [0, 1]))).toBe('noUnit');
    const unitId = addUnit(struct, [1, 2]);
    expect(getUnitProblem(struct, unitId)).toBeNull();
    expect(getUnitProblem(struct, unitId, 10_001)).toBe('tooLarge');
  });

  it('writes out as many as there may be', () => {
    const struct = createChain(['C', 'C', 'C', 'C']);
    const unitId = addUnit(struct, [1, 2]);
    fromUnitWriteOut(createRestruct(struct), unitId, MAX_WRITTEN_UNITS);
    expect(struct.atoms.size).toBe(2 + 2 * MAX_WRITTEN_UNITS);
  });
});

describe('fromBondStraightening', () => {
  it('turns the molecule of a bond until that is level or upright', () => {
    const struct = createChain(['C', 'N', 'O']);
    const other = struct.atoms.add(
      new Atom({ label: 'C', pp: new Vec2(9, 9) }),
    );
    const restruct = createRestruct(struct);
    const getPosition = (id: number) => struct.atoms.get(id)!.pp;
    const middle = Vec2.centre(getPosition(0), getPosition(1));

    fromBondStraightening(restruct, 0, false);
    expect(getPosition(0).y).toBeCloseTo(getPosition(1).y);
    expect(getPosition(0).x).toBeLessThan(getPosition(1).x);
    expect(
      Vec2.dist(Vec2.centre(getPosition(0), getPosition(1)), middle),
    ).toBeCloseTo(0);
    expect(Vec2.dist(getPosition(1), getPosition(2))).toBeCloseTo(1, 2);

    fromBondStraightening(restruct, 0, true);
    expect(getPosition(0).x).toBeCloseTo(getPosition(1).x);
    expect(getPosition(other)).toEqual(new Vec2(9, 9));
  });
});
