import {
  fromAtomAddition,
  fromIonsJoiningUnits,
  fromRepeatingUnitAddition,
} from 'application/editor';
import { Render, ReStruct } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import {
  Atom,
  Bond,
  getIonsLeftOut,
  getKeptIons,
  getPolymerChains,
  Struct,
  Vec2,
} from 'domain/entities';

/** Eight carbons in a zigzag, with charges on the fourth and the seventh. */
function createSalt(): Struct {
  const struct = new Struct();
  for (let i = 0; i < 8; i++) {
    struct.atoms.add(
      new Atom({
        label: 'C',
        charge: i === 3 || i === 6 ? -1 : null,
        pp: new Vec2(i * 0.866, (i % 2) * 0.5),
      }),
    );
    if (i > 0) {
      addBond(struct, i - 1, i);
    }
  }
  struct.initHalfBonds();
  struct.initNeighbors();
  struct.markFragments();
  return struct;
}

function addBond(struct: Struct, begin: number, end: number) {
  struct.bonds.add(new Bond({ begin, end, type: Bond.PATTERN.TYPE.SINGLE }));
}

const addIon = (struct: Struct, label: string, charge: number, pp: Vec2) =>
  struct.atoms.add(new Atom({ label, charge, pp }));

const besides = (struct: Struct, atomId: number) =>
  (struct.atoms.get(atomId) as Atom).pp.add(new Vec2(0, 0.7));

function createRestruct(struct: Struct): ReStruct {
  const options = { scale: 40, width: 100, height: 100 };
  const render = new Render(
    document as unknown as HTMLElement,
    options as unknown as RenderOptions,
  );
  return new ReStruct(struct, render);
}

const getUnits = (struct: Struct) =>
  [...struct.sgroups.values()].map(({ atoms }) => atoms);

/** Brackets around atoms, and the ions with them. */
function addUnit(restruct: ReStruct, atoms: number[]) {
  const action = fromRepeatingUnitAddition(restruct, atoms, 'square');
  return action.mergeWith(fromIonsJoiningUnits(restruct));
}

describe('ions beside a repeating unit', () => {
  it('are a part of it when they were there before', () => {
    const struct = createSalt();
    const sodium = addIon(struct, 'Na', 1, besides(struct, 3));
    const restruct = createRestruct(struct);
    const undo = addUnit(restruct, [2, 3]);
    expect(getUnits(struct)).toEqual([[2, 3, sodium]]);
    expect(getPolymerChains(struct)[0].units[0].formula).toContain('Na');

    const redo = undo.perform(restruct);
    expect(getUnits(struct)).toEqual([]);
    const undoAgain = redo.perform(restruct);
    expect(getUnits(struct)).toEqual([[2, 3, sodium]]);
    expect([...(struct.atoms.get(sodium)?.sgs ?? [])]).toHaveLength(1);

    // The same bonds again do not make a second one.
    fromRepeatingUnitAddition(restruct, [2, 3], 'curly');
    expect(getUnits(struct)).toEqual([[2, 3, sodium]]);
    expect(undoAgain.operations.length).toBeGreaterThan(0);
  });

  it('are when they are added later, as one step', () => {
    const struct = createSalt();
    const restruct = createRestruct(struct);
    addUnit(restruct, [2, 3]);
    const undo = fromAtomAddition(restruct, besides(struct, 3), {
      label: 'Na',
      charge: 1,
    });
    undo.mergeWith(fromIonsJoiningUnits(restruct));
    expect(getUnits(struct)).toEqual([[2, 3, 8]]);
    const redo = undo.perform(restruct);
    expect(getUnits(struct)).toEqual([[2, 3]]);
    expect(struct.atoms.has(8)).toBe(false);
    redo.perform(restruct);
    expect(getUnits(struct)).toEqual([[2, 3, 8]]);
    expect(struct.atoms.get(8)?.sgs.size).toBe(1);
  });

  it.each([
    ['of the same charge', -1, 3, 0.7],
    ['too far away', 1, 3, 1.6],
    ['by a charge out of the unit', 1, 6, 0.7],
    ['without a charge', 0, 3, 0.7],
  ])('are not when %s', (_, charge, atomId, distance) => {
    const struct = createSalt();
    const { pp } = struct.atoms.get(atomId) as Atom;
    addIon(struct, 'Na', charge, pp.add(new Vec2(0, distance)));
    addUnit(createRestruct(struct), [2, 3]);
    expect(getUnits(struct)).toEqual([[2, 3]]);
  });

  it('can have several atoms, and go to the units around it too', () => {
    const struct = createSalt();
    (struct.atoms.get(3) as Atom).charge = 1;
    const restruct = createRestruct(struct);
    addUnit(restruct, [2, 3]);
    addUnit(restruct, [1, 2, 3, 4]);
    const position = besides(struct, 3);
    const oxygen = addIon(struct, 'O', -1, position);
    const carbon = addIon(struct, 'C', 0, position.add(new Vec2(0, 1)));
    addBond(struct, oxygen, carbon);
    fromIonsJoiningUnits(restruct);
    expect(getUnits(struct).map((atoms) => atoms.toSorted())).toEqual([
      [2, 3, oxygen, carbon],
      [1, 2, 3, 4, oxygen, carbon],
    ]);
  });

  it('go with their charge when a bracket is dragged', () => {
    const struct = createSalt();
    const sodium = addIon(struct, 'Na', 1, besides(struct, 3));
    // Put in the brackets by hand, far from any charge
    const lithium = addIon(struct, 'Li', 1, new Vec2(2, 6));
    const previous = [2, 3, sodium, lithium];
    expect(getKeptIons(struct, previous, [2, 3, 4])).toEqual([sodium, lithium]);
    expect(getKeptIons(struct, previous, [2])).toEqual([lithium]);
  });

  it('are named when they are not counted', () => {
    const struct = createSalt();
    addIon(struct, 'Na', 1, new Vec2(0, 9));
    addIon(struct, 'Na', 1, new Vec2(3, 9));
    const calcium = addIon(struct, 'Ca', 2, new Vec2(6, 9));
    addIon(struct, 'O', 0, new Vec2(9, 9));
    addUnit(createRestruct(struct), [2, 3]);
    expect(getIonsLeftOut(struct)).toEqual(['Na+', 'Ca 2+']);
    expect(getIonsLeftOut(struct, [calcium])).toEqual(['Ca 2+']);
    expect(getIonsLeftOut(struct, [0])).toEqual([]);
  });
});
