import { SGroup } from './sgroup';
import type { Struct } from './struct';
import { Vec2 } from './vec2';

/**
 * Repeating units of polymers: brackets that sit on the two bonds they cut,
 * as opposed to a box around the atoms.
 */

export interface UnitBracket {
  // The middle of the bracket, on the bond it cuts
  center: Vec2;
  // Away from the unit, of length 1
  out: Vec2;
  height: number;
}

// The value of `placement` in KET
export const BRACKETS_ON_BONDS = 'bonds';

type AtomAndOutside = readonly [inside: number, outside: number];

// The first that keeps clear of other atoms is taken, or else the last.
const BRACKET_HEIGHTS = [1.5, 1.2, 0.9];
const ATOM_CLEARANCE = 0.35;
// Below this (cosine of 60 degrees) a bracket turns to stand across its bond.
const MIN_ALIGNMENT = 0.5;
const FALLBACK_PADDING = new Vec2(0.35, 0.55);

/** Whether the brackets of a group are on the bonds that lead out of it. */
export function hasBracketsOnBonds(sgroup: SGroup): boolean {
  return (
    sgroup.type !== SGroup.TYPES.DAT &&
    sgroup.data.bracketPlacement === BRACKETS_ON_BONDS
  );
}

function getBondsOut(struct: Struct, atoms: Set<number>): AtomAndOutside[] {
  const result: AtomAndOutside[] = [];
  struct.bonds.forEach((bond) => {
    // A haptic bond to a group of atoms is where the first of them is.
    const [begin, end] = [bond.begin, bond.end].map(
      (id) => struct.attachmentGroups.get(id)?.atomIds[0] ?? id,
    );
    if (atoms.has(begin) && !atoms.has(end)) {
      result.push([begin, end]);
    } else if (atoms.has(end) && !atoms.has(begin)) {
      result.push([end, begin]);
    }
  });
  return result;
}

/** Whether brackets on bonds can go around these atoms. */
export function isRepeatingUnit(
  struct: Struct,
  atoms: Iterable<number>,
): boolean {
  return getBondsOut(struct, new Set(atoms)).length === 2;
}

/**
 * The atoms between two bonds. Of the two parts of a ring, the one with the
 * preferred atom, or else the smaller.
 */
export function getUnitBetweenBonds(
  struct: Struct,
  firstBondId: number,
  secondBondId: number,
  preferredAtomId?: number,
): number[] | null {
  const first = struct.bonds.get(firstBondId);
  const second = struct.bonds.get(secondBondId);
  if (!first || !second || firstBondId === secondBondId) {
    return null;
  }

  const cutEnds = [first.begin, first.end, second.begin, second.end];
  if (!cutEnds.every((atomId) => struct.atoms.has(atomId))) {
    return null;
  }

  const neighbors = new Map<number, number[]>();
  // A haptic bond can end at a group of atoms.
  const getAtomIds = (endId: number) =>
    struct.attachmentGroups.get(endId)?.atomIds ?? [endId];
  struct.bonds.forEach(({ begin, end }, bondId) => {
    if (bondId === firstBondId || bondId === secondBondId) return;
    const ends = [...getAtomIds(begin), ...getAtomIds(end)];
    ends.forEach((atomId) =>
      neighbors.set(atomId, [...(neighbors.get(atomId) ?? []), ...ends]),
    );
  });

  const getPart = (start: number) => {
    const part = new Set<number>();
    const queue = [start];
    for (let atom = queue.pop(); atom !== undefined; atom = queue.pop()) {
      if (part.has(atom)) continue;
      part.add(atom);
      queue.push(...(neighbors.get(atom) ?? []));
    }
    return part;
  };
  // Each bond has one end in the unit and one outside.
  const isCutOff = (part: Set<number>) =>
    [first, second].every(
      ({ begin, end }) => part.has(begin) !== part.has(end),
    );

  const isPreferred = (part: Set<number>) =>
    preferredAtomId !== undefined && part.has(preferredAtomId);

  const [unit] = [first.begin, first.end]
    .map(getPart)
    .filter(isCutOff)
    .sort(
      (a, b) =>
        Number(isPreferred(b)) - Number(isPreferred(a)) || a.size - b.size,
    );

  return unit ? [...unit].sort((a, b) => a - b) : null;
}

/** The two ends of a bracket, the lower one first; of a lying one, the right. */
export function getBracketEnds({
  center,
  out,
  height,
}: UnitBracket): [Vec2, Vec2] {
  const along = out.rotateSC(1, 0);
  const a = center.addScaled(along, 0.5 * height);
  const b = center.addScaled(along, -0.5 * height);
  const isLying = Math.abs(a.y - b.y) < 1e-6;
  return (isLying ? a.x > b.x : a.y > b.y) ? [a, b] : [b, a];
}

export function getDistanceToBracket(bracket: UnitBracket, pos: Vec2): number {
  return getDistanceToSegment(pos, ...getBracketEnds(bracket));
}

function getDistanceToSegment(pos: Vec2, a: Vec2, b: Vec2): number {
  const ab = Vec2.diff(b, a);
  const t = Vec2.dot(Vec2.diff(pos, a), ab) / Vec2.dot(ab, ab);
  return Vec2.dist(pos, a.addScaled(ab, Math.min(Math.max(t, 0), 1)));
}

/**
 * The brackets of a group that has them on bonds: on the two that lead out of
 * it, or left and right of its atoms when there are not two.
 */
export function getUnitBrackets(
  struct: Struct,
  sgroup: SGroup,
): [UnitBracket, UnitBracket] | null {
  if (!hasBracketsOnBonds(sgroup) || sgroup.atoms.length === 0) {
    return null;
  }

  const bondsOut = getBondsOut(struct, new Set(sgroup.atoms));
  return bondsOut.length === 2
    ? getBracketsOnBonds(struct, bondsOut[0], bondsOut[1])
    : getBracketsAroundAtoms(struct, sgroup);
}

function getBracketsOnBonds(
  struct: Struct,
  first: AtomAndOutside,
  second: AtomAndOutside,
): [UnitBracket, UnitBracket] {
  const ends = [first, second].map((bond) =>
    bond.map((atomId) => getVisiblePosition(struct, atomId)),
  );
  const centers = ends.map(([inside, outside]) =>
    Vec2.lc2(inside, 0.5, outside, 0.5),
  );
  const axis = Vec2.diff(centers[1], centers[0]).normalized();

  // Both stand across the chain, unless it turns back on itself.
  const getOut = (index: number, along: Vec2) => {
    const bond = Vec2.diff(ends[index][1], ends[index][0]).normalized();
    return Vec2.dot(along, bond) < MIN_ALIGNMENT ? bond : along;
  };
  const outs = [getOut(0, axis.negated()), getOut(1, axis)];

  const getPair = (height: number): [UnitBracket, UnitBracket] => [
    { center: centers[0], out: outs[0], height },
    { center: centers[1], out: outs[1], height },
  ];
  const isClear = (bracket: UnitBracket, bond: AtomAndOutside) =>
    [...struct.atoms.entries()].every(
      ([atomId, atom]) =>
        bond.includes(atomId) ||
        getDistanceToBracket(bracket, atom.pp) > ATOM_CLEARANCE,
    );

  const pairs = BRACKET_HEIGHTS.map(getPair);
  return (
    pairs.find(([a, b]) => isClear(a, first) && isClear(b, second)) ??
    pairs[pairs.length - 1]
  );
}

function getBracketsAroundAtoms(
  struct: Struct,
  sgroup: SGroup,
): [UnitBracket, UnitBracket] {
  const box = SGroup.getObjBBox(sgroup.atoms, struct).extend(
    FALLBACK_PADDING,
    FALLBACK_PADDING,
  );
  const y = 0.5 * (box.p0.y + box.p1.y);
  const height = box.p1.y - box.p0.y;
  return [
    { center: new Vec2(box.p0.x, y), out: new Vec2(-1, 0), height },
    { center: new Vec2(box.p1.x, y), out: new Vec2(1, 0), height },
  ];
}

/** The atoms of a collapsed group are all seen in one place. */
function getVisiblePosition(struct: Struct, atomId: number): Vec2 {
  const atom = struct.atoms.get(atomId);
  if (!atom) {
    return new Vec2();
  }
  for (const sgroupId of atom.sgs.values()) {
    const sgroup = struct.sgroups.get(sgroupId);
    if (sgroup?.isContracted()) {
      return sgroup.getContractedPosition(struct).position;
    }
  }
  return atom.pp;
}
