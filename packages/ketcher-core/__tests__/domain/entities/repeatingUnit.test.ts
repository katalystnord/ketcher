import {
  Atom,
  AttachmentGroup,
  Bond,
  type BracketShape,
  getBracketEnds,
  getBracketShape,
  getUnitBetweenBonds,
  getUnitBrackets,
  isRepeatingUnit,
  keepBracketShapes,
  SGroup,
  Struct,
  Vec2,
} from 'domain/entities';
import { KetSerializer } from 'domain/serializers/ket/ketSerializer';
import { MolSerializer } from 'domain/serializers/mol/molSerializer';

/** A zigzag of carbons with single bonds, from left to right. */
function createChain(length: number, isUpright = false): Struct {
  const struct = new Struct();
  for (let i = 0; i < length; i++) {
    const [x, y] = [i * 0.866, (i % 2) * 0.5];
    struct.atoms.add(
      new Atom({ label: 'C', pp: isUpright ? new Vec2(y, x) : new Vec2(x, y) }),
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

function addUnit(struct: Struct, atoms: number[], shape?: BracketShape) {
  const sgroup = new SGroup(SGroup.TYPES.SRU);
  sgroup.data.subscript = 'n';
  sgroup.data.brackets = shape;
  sgroup.id = struct.sgroups.add(sgroup);
  atoms.forEach((atomId) => struct.atomAddToSGroup(sgroup.id, atomId));
  struct.sGroupForest.insert(sgroup);
  return sgroup;
}

const getMiddle = (struct: Struct, bondId: number) =>
  struct.bonds.get(bondId)?.getCenter(struct) as Vec2;

const expectClose = (actual: Vec2, expected: Vec2) =>
  expect(Vec2.dist(actual, expected)).toBeLessThan(1e-9);

describe('getUnitBetweenBonds', () => {
  it('gives the atoms between two bonds of a chain in any order', () => {
    const struct = createChain(6);
    expect(getUnitBetweenBonds(struct, 1, 3)).toEqual([2, 3]);
    expect(getUnitBetweenBonds(struct, 3, 1)).toEqual([2, 3]);
    expect(getUnitBetweenBonds(struct, 1, 1)).toBeNull();
  });

  it('takes side groups along', () => {
    const struct = createChain(6);
    struct.atoms.add(new Atom({ label: 'O', pp: new Vec2(1.7, -1) }));
    addBond(struct, 2, 6);
    expect(getUnitBetweenBonds(struct, 1, 3)).toEqual([2, 3, 6]);
  });

  it('gives nothing for bonds of two molecules, or one in a ring', () => {
    const two = createChain(3);
    createChain(3).mergeInto(two);
    expect(getUnitBetweenBonds(two, 0, 2)).toBeNull();

    const ring = createChain(5);
    addBond(ring, 0, 2);
    expect(getUnitBetweenBonds(ring, 0, 3)).toBeNull();
  });

  it('takes along a metal over atoms of the unit, but not by its bond', () => {
    const struct = createChain(6);
    const metal = struct.atoms.add(new Atom({ label: 'Fe', pp: new Vec2() }));
    const group = new AttachmentGroup({ atomIds: [2, 3] });
    const haptic = struct.bonds.add(
      new Bond({
        begin: struct.addAttachmentGroup(group),
        end: metal,
        type: Bond.PATTERN.TYPE.HAPTIC,
      }),
    );
    expect(getUnitBetweenBonds(struct, 1, 3)).toEqual([2, 3, metal]);
    expect(isRepeatingUnit(struct, [2, 3, metal])).toBe(true);
    expect(getUnitBetweenBonds(struct, 1, haptic)).toBeNull();
  });

  it('gives the smaller part of a ring, or the one that is preferred', () => {
    const ring = createChain(5);
    addBond(ring, 0, 4);
    expect(getUnitBetweenBonds(ring, 0, 1)).toEqual([1]);
    expect(getUnitBetweenBonds(ring, 0, 1, 3)).toEqual([0, 2, 3, 4]);
  });
});

describe('getUnitBrackets', () => {
  it('puts the brackets upright on the middles of the bonds', () => {
    const struct = createChain(6);
    const [left, right] =
      getUnitBrackets(struct, addUnit(struct, [2, 3], 'square')) ?? [];
    if (!left || !right) throw new Error('No brackets');

    expectClose(left.center, getMiddle(struct, 1));
    expectClose(right.center, getMiddle(struct, 3));
    expectClose(left.out, new Vec2(-1, 0));
    expectClose(right.out, new Vec2(1, 0));
  });

  it('lays them down across a chain that goes down', () => {
    const struct = createChain(6, true);
    const [upper, lower] =
      getUnitBrackets(struct, addUnit(struct, [2, 3], 'curly')) ?? [];
    if (!upper || !lower) throw new Error('No brackets');

    expectClose(upper.out, new Vec2(0, -1));
    expectClose(lower.out, new Vec2(0, 1));
    const [first, second] = getBracketEnds(lower);
    expect(first.x).toBeGreaterThan(second.x);
  });

  it('leaves groups without a shape to the box around the atoms', () => {
    const struct = createChain(6);
    expect(getUnitBrackets(struct, addUnit(struct, [2, 3]))).toBeNull();
  });

  it('goes around the atoms when there are not two bonds to sit on', () => {
    const struct = createChain(6);
    const brackets = getUnitBrackets(struct, addUnit(struct, [4, 5], 'square'));
    expect(isRepeatingUnit(struct, [4, 5])).toBe(false);
    expect(brackets?.[0].center.x).toBeLessThan(4 * 0.866);
    expect(brackets?.[1].center.x).toBeGreaterThan(5 * 0.866);
    expect(brackets?.[0].center.y).toBe(brackets?.[1].center.y);
  });
});

describe('bracket shapes in files', () => {
  const shapes = ['square', 'parenthetic', 'curly'] as const;
  const getShapes = (struct: Struct) =>
    [...struct.sgroups.values()].map(getBracketShape);

  it.each(shapes)('keeps %s brackets in KET, as Indigo writes them', (type) => {
    const struct = createChain(6);
    addUnit(struct, [2, 3], type);
    const ket = new KetSerializer().serialize(struct);
    expect(JSON.parse(ket).mol0.sgroups[0].brackets).toEqual({
      opening: { type },
      closing: { type },
    });
    expect(getShapes(new KetSerializer().deserialize(ket))).toEqual([type]);
  });

  it.each([
    ['square', 0, 'square'],
    ['parenthetic', 1, 'parenthetic'],
    ['curly', 0, 'square'],
  ] as const)('writes %s brackets to molfiles as %s', (shape, code, readAs) => {
    const struct = createChain(6);
    addUnit(struct, [2, 3], shape);
    const molfile = new MolSerializer().serialize(struct);
    expect(molfile).toContain(`M  SBT  1   1   ${code}\n`);
    const x = getMiddle(struct, 1).x.toFixed(4);
    expect(molfile).toContain(`M  SDI   1  4    ${x}`);
    expect(getShapes(new MolSerializer().deserialize(molfile))).toEqual([
      readAs,
    ]);
  });

  it('adds nothing for a group without a shape', () => {
    const struct = createChain(6);
    addUnit(struct, [2, 3]);
    expect(new KetSerializer().serialize(struct)).not.toContain('brackets');
  });

  it('gets the shapes back after Indigo dropped them', () => {
    const before = createChain(6);
    addUnit(before, [2, 3], 'parenthetic');
    const after = createChain(6);
    addUnit(after, [2, 3]);
    keepBracketShapes(before, after);
    expect(getShapes(after)).toEqual(['parenthetic']);
  });
});
