import {
  fromArrangement,
  fromFlip,
  fromMultipleMove,
  fromRotate,
} from 'application/editor/actions';
import { Render, ReStruct } from 'application/render';
import type { RenderOptions } from 'application/render/render.types';
import {
  Atom,
  Bond,
  getArrowHolder,
  getArrowSpot,
  getNeighborSpot,
  putHeldArrowsBack,
  removeHeldArrows,
  RxnArrow,
  RxnArrowMode,
  Struct,
  Vec2,
} from 'domain/entities';

/**
 * Two molecules of two atoms, with an arrow from the bond of one to an atom of
 * the other.
 */
function createAttack(mode = RxnArrowMode.EllipticalArcFilledTriangle) {
  const struct = new Struct();
  [0, 1, 4, 5].forEach((x, index) => {
    struct.atoms.add(new Atom({ label: 'C', pp: new Vec2(x, 0) }));
    if (index % 2 === 1) {
      const type = Bond.PATTERN.TYPE.SINGLE;
      struct.bonds.add(new Bond({ begin: index - 1, end: index, type }));
    }
  });
  struct.initHalfBonds();
  struct.initNeighbors();
  struct.markFragments();
  const pos = [new Vec2(0.5, 0), new Vec2(4, -0.3)];
  struct.addRxnArrow(new RxnArrow({ mode, pos, height: 1 }));
  return struct;
}

function createRestruct(struct = createAttack()): ReStruct {
  const options = { scale: 40, width: 100, height: 100 };
  const render = new Render(
    document as unknown as HTMLElement,
    options as unknown as RenderOptions,
  );
  return new ReStruct(struct, render);
}

const getArrow = (struct: Struct) => struct.rxnArrows.get(0) as RxnArrow;

function expectEnds(
  struct: Struct,
  start: [number, number],
  end: [number, number],
) {
  const ends = getArrow(struct).pos.flatMap(({ x, y }) => [x, y]);
  [...start, ...end].forEach((value, index) =>
    expect(ends[index]).toBeCloseTo(value),
  );
}

describe('arrows that hold on to atoms and bonds', () => {
  it('go along with what they are at', () => {
    const restruct = createRestruct();
    const struct = restruct.molecule;
    const undo = fromMultipleMove(restruct, { atoms: [0, 1] }, new Vec2(0, 2));
    expectEnds(struct, [0.5, 2], [4, -0.3]);
    const redo = undo.perform(restruct);
    expectEnds(struct, [0.5, 0], [4, -0.3]);
    redo.perform(restruct);
    expectEnds(struct, [0.5, 2], [4, -0.3]);

    fromMultipleMove(restruct, { atoms: [2] }, new Vec2(1, 0));
    expectEnds(struct, [0.5, 2], [5, -0.3]);
    // One atom of a bond takes the middle of it half as far.
    fromMultipleMove(restruct, { atoms: [1] }, new Vec2(1, 0));
    expectEnds(struct, [1, 2], [5, -0.3]);
  });

  it('stay at the other molecule when they are moved with one', () => {
    const restruct = createRestruct();
    const { molecule } = restruct;
    const d = new Vec2(0, 1);
    fromMultipleMove(restruct, { atoms: [0, 1], rxnArrows: [0] }, d);
    expectEnds(molecule, [0.5, 1], [4, -0.3]);
    // Everything, or only the arrow: as ever
    const all = { atoms: [0, 1, 2, 3], rxnArrows: [0] };
    fromMultipleMove(restruct, all, d);
    expectEnds(molecule, [0.5, 2], [4, 0.7]);
    fromMultipleMove(restruct, { rxnArrows: [0] }, d);
    expectEnds(molecule, [0.5, 3], [4, 1.7]);
  });

  it('are only the curved ones', () => {
    const restruct = createRestruct(createAttack(RxnArrowMode.OpenAngle));
    fromMultipleMove(restruct, { atoms: [0, 1, 2, 3] }, new Vec2(0, 2));
    expectEnds(restruct.molecule, [0.5, 0], [4, -0.3]);
  });

  it('turn with a molecule, and bend the other way in a mirror', () => {
    const restruct = createRestruct();
    const { molecule } = restruct;
    const atoms = [0, 1, 2, 3];
    const center = new Vec2(2.5, 0);
    fromRotate(restruct, { atoms }, center, Math.PI);
    expectEnds(molecule, [4.5, 0], [1, 0.3]);
    fromRotate(restruct, { atoms }, center, Math.PI);

    const undo = fromFlip(restruct, { atoms }, 'vertical', center);
    expectEnds(molecule, [0.5, 0], [4, 0.3]);
    expect(getArrow(molecule).height).toBe(-1);
    undo.perform(restruct);
    expectEnds(molecule, [0.5, 0], [4, -0.3]);
    expect(getArrow(molecule).height).toBe(1);
    // With the arrow selected it is turned over once, not twice.
    fromFlip(restruct, { atoms, rxnArrows: [0] }, 'horizontal', center);
    expectEnds(molecule, [4.5, 0], [1, -0.3]);
    expect(getArrow(molecule).height).toBe(-1);
  });

  it('are not in the way of aligning', () => {
    const restruct = createRestruct();
    const { molecule } = restruct;
    molecule.atoms.get(2)!.pp.y = 1;
    molecule.atoms.get(3)!.pp.y = 1;
    getArrow(molecule).pos[1].y = 0.7;
    const selection = { atoms: [0, 1, 2, 3], rxnArrows: [0] };
    fromArrangement(restruct, selection, 'top');
    expectEnds(molecule, [0.5, 0], [4, -0.3]);
  });

  it('are not handed to molecules that pass, and aligning can be undone', () => {
    const restruct = createRestruct();
    const { molecule } = restruct;
    [2, 3].forEach((id) => {
      molecule.atoms.get(id)!.pp.y = 3;
    });
    getArrow(molecule).pos[1].y = 2.7;
    const undo = fromArrangement(restruct, { atoms: [0, 2] }, 'right');
    expectEnds(molecule, [4.5, 0], [4, 2.7]);
    const redo = undo.perform(restruct);
    expectEnds(molecule, [0.5, 0], [4, 2.7]);
    const undoAgain = redo.perform(restruct);
    expectEnds(molecule, [4.5, 0], [4, 2.7]);
    undoAgain.perform(restruct);
    expectEnds(molecule, [0.5, 0], [4, 2.7]);
    expect(getArrow(molecule).height).toBe(1);
  });

  it('do not hold on to the preview of a template', () => {
    const struct = createAttack();
    [2, 3].forEach((id) => {
      struct.atoms.get(id)!.isPreview = true;
    });
    expect(getArrowHolder(struct, new Vec2(4, 0))).toBeNull();
    expect(getArrowHolder(struct, new Vec2(4.5, 0))).toBeNull();
  });

  it('can be as short as from a bond to its own atom', () => {
    const struct = createAttack();
    const [middle, atom] = [new Vec2(0.5, 0), new Vec2(0.9, 0)];
    expect(getNeighborSpot(struct, middle, atom)).toEqual(new Vec2(1, 0));
    expect(getNeighborSpot(struct, middle, new Vec2(0.55, 0))).toBeNull();
  });

  it('are found again by the hydrogens of their molecule', () => {
    // A carbon with a hydrogen, and one without
    const [before, after] = [createAttack(), createAttack()];
    before.atoms.get(1)!.label = 'H';
    before.bonds.delete(1);
    before.atoms.delete(3);
    after.atoms.get(3)!.label = 'H';
    after.bonds.delete(0);
    after.atoms.delete(1);
    removeHeldArrows(after);
    putHeldArrowsBack(before, after);
    expect([...after.rxnArrows.values()][0].pos[0].x).toBeCloseTo(4.5);
  });

  it('find their holders, and the middle of a bond', () => {
    const struct = createAttack();
    const nearBond = new Vec2(0.6, 0.2);
    expect(getArrowHolder(struct, nearBond)).toEqual({ map: 'bonds', id: 0 });
    expect(getArrowSpot(struct, nearBond)).toEqual(new Vec2(0.5, 0));
    const nearAtom = new Vec2(4.1, -0.3);
    expect(getArrowHolder(struct, nearAtom)).toEqual({ map: 'atoms', id: 2 });
    expect(getArrowSpot(struct, nearAtom)).toEqual(nearAtom);
    expect(getArrowHolder(struct, new Vec2(2.5, 0))).toBeNull();
  });

  it('are put back after layout', () => {
    const [before, after] = [createAttack(), createAttack()];
    removeHeldArrows(after);
    expect(after.rxnArrows.size).toBe(0);
    after.atoms.forEach((atom) => {
      atom.pp = atom.pp.add(new Vec2(3, 1));
    });
    putHeldArrowsBack(before, after);
    const [{ height, pos }] = [...after.rxnArrows.values()];
    const ends = pos.map(({ x, y }) => [+x.toFixed(6), +y.toFixed(6)]);
    expect([height, ...ends]).toEqual([1, [3.5, 1], [7, 0.7]]);
  });

  it('are found again when Indigo sends molecules in another order', () => {
    const before = createAttack();
    Object.assign(before.atoms.get(0) as Atom, { label: 'N' });
    const [mode, free] = [RxnArrowMode.EllipticalArcFilledTriangle, 9];
    const pos = [new Vec2(free, 3), new Vec2(4, -0.3)];
    before.addRxnArrow(new RxnArrow({ mode, pos, height: 1 }));

    const after = new Struct();
    [2, 3, 0, 1].forEach((id) => {
      const atom = before.atoms.get(id) as Atom;
      const pp = atom.pp.add(new Vec2(3, 1));
      after.atoms.add(new Atom({ label: atom.label, pp }));
    });
    [0, 2].forEach((begin) =>
      after.bonds.add(
        new Bond({ begin, end: begin + 1, type: Bond.PATTERN.TYPE.SINGLE }),
      ),
    );
    putHeldArrowsBack(before, after);

    const ends = [...after.rxnArrows.values()].map((arrow) =>
      arrow.pos.map(({ x, y }) => [+x.toFixed(6), +y.toFixed(6)]),
    );
    expect(ends).toEqual([
      [
        [3.5, 1],
        [7, 0.7],
      ],
      [
        [12, 4],
        [7, 0.7],
      ],
    ]);
  });
});
