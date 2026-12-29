import type { ReStruct } from 'application/render';
import { Bond } from 'domain/entities/bond';
import { getArrowsAfterMove } from 'domain/entities/heldArrow';
import {
  type BondOut,
  getConnectedAtoms,
  getSortedBondsOut,
} from 'domain/entities/repeatingUnit';
import { SGroup } from 'domain/entities/sgroup';
import type { Struct } from 'domain/entities/struct';
import { Vec2 } from 'domain/entities/vec2';
import {
  AtomAdd,
  AtomMove,
  BondAdd,
  BondDelete,
  CalcImplicitH,
  FragmentAddStereoAtom,
  FragmentStereoFlag,
  RxnArrowReshape,
  SGroupAddToHierarchy,
  SGroupAtomAdd,
  SGroupAtomRemove,
  SGroupAttribute,
  SGroupCreate,
  SGroupDataMove,
  SGroupDelete,
  SGroupRemoveFromHierarchy,
} from '../operations';
import type { BaseOperation } from '../operations/BaseOperation';
import { SGroupAttachmentPointAdd } from '../operations/sgroup/sgroupAttachmentPoints';
import { Action } from './action';
import { fromRGroupAttachmentPointAddition } from './rgroupAttachmentPoint';
import { flipBonds } from './rotate';

/** More units than this are of no use in a drawing. */
export const MAX_WRITTEN_UNITS = 200;

/** Why a repeating unit cannot be written out. */
export type UnitProblem = 'noUnit' | 'ring' | 'differentBonds' | 'unknownOrder';

/** Turning, or mirroring, from one place to another. */
interface Placing {
  isMirrored: boolean;
  angle: number;
  from: Vec2;
  to: Vec2;
}

type Line = readonly [Vec2, Vec2];

const getMiddle = ([a, b]: Line) => Vec2.centre(a, b);
const getAngle = ([a, b]: Line) => Vec2.diff(b, a).oxAngle();

function applyPlacing(
  { isMirrored, angle, from, to }: Placing,
  position: Vec2,
): Vec2 {
  const { x, y } = Vec2.diff(position, from);
  return new Vec2(x, isMirrored ? -y : y).rotate(angle).add(to);
}

const getHalfTurn = (line: Line): Placing => ({
  isMirrored: false,
  angle: Math.PI,
  from: getMiddle(line),
  to: getMiddle(line),
});

/** Lays one bond on another, turned. */
const getTurned = (a: Line, b: Line): Placing => ({
  isMirrored: false,
  angle: getAngle(b) - getAngle(a),
  from: getMiddle(a),
  to: getMiddle(b),
});

/**
 * Lays the bond into a unit on the one out of it so that units following each
 * other go straight on: a zigzag needs every other one mirrored.
 */
function getOnward(a: Line, b: Line): Placing {
  const turned = getTurned(a, b);
  const angle = getAngle(a) + getAngle(b);
  const axis = new Vec2(1, 0).rotate(angle / 2);
  const isAhead =
    Math.abs(Vec2.dot(Vec2.diff(turned.to, turned.from), axis)) > 0.5;
  const isTurned = Math.abs(Math.sin(turned.angle / 2)) > 0.05;
  return isTurned && isAhead ? { ...turned, isMirrored: true, angle } : turned;
}

function getBonds(struct: Struct, sgroupId: number): [BondOut, BondOut] | null {
  const sgroup = struct.sgroups.get(sgroupId);
  if (sgroup?.type !== SGroup.TYPES.SRU) {
    return null;
  }
  const bondsOut = getSortedBondsOut(struct, new Set(sgroup.atoms));
  const isPlain = [
    ...sgroup.atoms,
    ...bondsOut.map(({ outside }) => outside),
  ].every(
    (atomId) =>
      struct.atoms.has(atomId) && !struct.isAtomFromMacromolecule(atomId),
  );
  return isPlain && bondsOut.length === 2 ? [bondsOut[0], bondsOut[1]] : null;
}

export function getUnitProblem(
  struct: Struct,
  sgroupId: number,
): UnitProblem | null {
  const bonds = getBonds(struct, sgroupId);
  if (!bonds) {
    return 'noUnit';
  }
  const [first, last] = bonds;
  if (struct.sgroups.get(sgroupId)?.data.connectivity === 'eu') {
    return 'unknownOrder';
  }
  if (
    struct.bonds.get(first.bondId)?.type !== struct.bonds.get(last.bondId)?.type
  ) {
    return 'differentBonds';
  }
  const tail = getConnectedAtoms(struct, last.outside, [last.bondId]);
  return tail.has(first.outside) || tail.has(last.inside) ? 'ring' : null;
}

/** Performs operations one by one, as each needs the ids of those before. */
class Steps {
  readonly action = new Action();

  constructor(private readonly restruct: ReStruct) {}

  run(operation: BaseOperation) {
    this.action.addOp(operation.perform(this.restruct));
  }

  addAtom(attributes: ConstructorParameters<typeof AtomAdd>[0], pos: Vec2) {
    const operation = new AtomAdd(attributes, pos);
    this.run(operation);
    return operation.data.aid as number;
  }
}

function removeGroup(steps: Steps, id: number, sgroup: SGroup) {
  steps.run(new SGroupRemoveFromHierarchy(id));
  // From the last on, so that undo puts them back in the same order
  [...sgroup.atoms]
    .reverse()
    .forEach((atomId) => steps.run(new SGroupAtomRemove(id, atomId)));
  // For undo: a group that is made again has only what an operation gives it.
  Object.entries(sgroup.getAttrs()).forEach(([key, value]) =>
    steps.run(new SGroupAttribute(id, key, value)),
  );
  steps.run(new SGroupDelete(id));
}

function copyGroup(
  steps: Steps,
  id: number,
  sgroup: SGroup,
  atomIds: Map<number, number>,
  place: (position: Vec2) => Vec2,
) {
  const isSuperatom = sgroup.type === SGroup.TYPES.SUP;
  steps.run(
    new SGroupCreate(
      id,
      sgroup.type,
      sgroup.pp ? place(sgroup.pp) : undefined,
      isSuperatom ? sgroup.isExpanded() : undefined,
      isSuperatom ? sgroup.data.name : undefined,
    ),
  );
  sgroup.atoms.forEach((atomId) =>
    steps.run(new SGroupAtomAdd(id, atomIds.get(atomId))),
  );
  sgroup
    .cloneAttachmentPoints(atomIds)
    .forEach((point) => steps.run(new SGroupAttachmentPointAdd(id, point)));
  steps.run(
    sgroup.type === SGroup.TYPES.DAT
      ? new SGroupAddToHierarchy(id, -1, [])
      : new SGroupAddToHierarchy(id),
  );
  Object.entries(sgroup.getAttrs()).forEach(([key, value]) =>
    steps.run(new SGroupAttribute(id, key, value)),
  );
}

/** Writes out so many of a repeating unit, in place of its brackets. */
export function fromUnitWriteOut(
  restruct: ReStruct,
  sgroupId: number,
  count: number,
): Action {
  const struct = restruct.molecule;
  const sgroup = struct.sgroups.get(sgroupId);
  const bonds = getBonds(struct, sgroupId);
  const lastBond = struct.bonds.get(bonds?.[1].bondId ?? -1)?.clone();
  if (!sgroup || !bonds || !lastBond || getUnitProblem(struct, sgroupId)) {
    return new Action();
  }

  const [first, last] = bonds;
  const unit = [...sgroup.atoms];
  const isFlipping = sgroup.data.connectivity === 'hh';
  const steps = new Steps(restruct);
  removeGroup(steps, sgroupId, sgroup);
  if (count < 2) {
    steps.action.operations.reverse();
    return steps.action;
  }

  const unitSet = new Set(unit);
  const getPosition = (atomId: number) =>
    struct.atoms.get(atomId)?.pp ?? new Vec2();
  const before: Line = [getPosition(first.outside), getPosition(first.inside)];
  const after: Line = [getPosition(last.inside), getPosition(last.outside)];
  const unitAtoms = unit.flatMap((atomId) => {
    const atom = struct.atoms.get(atomId)?.clone();
    // A mapping number is for one atom.
    return atom ? [{ atomId, atom: Object.assign(atom, { aam: 0 }) }] : [];
  });
  const unitBonds = [...struct.bonds.values()].filter(
    ({ begin, end }) => unitSet.has(begin) && unitSet.has(end),
  );
  const groups = [...struct.sgroups.entries()].filter(([, { atoms }]) =>
    atoms.some((atomId) => unitSet.has(atomId)),
  );
  const innerGroups = groups
    .map(([, group]) => group)
    .filter(({ atoms }) => atoms.every((atomId) => unitSet.has(atomId)));
  // Groups around the unit are around all of them.
  const outerGroupIds = groups
    .filter(
      ([, { atoms }]) =>
        atoms.length > unit.length &&
        unit.every((atomId) => atoms.includes(atomId)),
    )
    .map(([id]) => id);

  const tail = getConnectedAtoms(struct, last.outside, [last.bondId]);
  steps.run(new BondDelete(last.bondId));

  const getStereo = ({ type, stereo }: Bond, isMirrored: boolean) => {
    const { UP, DOWN } = Bond.PATTERN.STEREO;
    if (!isMirrored || type !== Bond.PATTERN.TYPE.SINGLE) return stereo;
    if (stereo === UP) return DOWN;
    return stereo === DOWN ? UP : stereo;
  };
  const addBond = (
    bond: Bond,
    begin: number,
    end: number,
    isMirrored: boolean,
  ) => {
    const copy = Object.assign(bond.clone(), {
      stereo: getStereo(bond, isMirrored),
    });
    steps.run(new BondAdd(begin, end, copy));
  };
  const join = (inner: number, outer: number, isMirrored: boolean) =>
    lastBond.begin === last.inside
      ? addBond(lastBond, inner, outer, isMirrored)
      : addBond(lastBond, outer, inner, isMirrored);

  // The last of the placings comes first.
  let place = (position: Vec2) => position;
  let isMirrored = false;
  const addPlacing = (placing: Placing) => {
    const previous = place;
    place = (position) => previous(applyPlacing(placing, position));
    isMirrored = isMirrored !== placing.isMirrored;
  };

  const onward = getOnward(before, after);
  const added: number[] = [];
  let end = last.inside;
  for (let n = 1; n < count; n++) {
    const isTurned = isFlipping && n % 2 === 1;
    if (isFlipping) {
      addPlacing(getHalfTurn(isTurned ? after : before));
    } else {
      addPlacing(onward);
    }

    const atomIds = new Map<number, number>();
    unitAtoms.forEach(({ atomId, atom }) => {
      atomIds.set(atomId, steps.addAtom(atom, place(atom.pp)));
    });
    const getCopy = (atomId: number) => atomIds.get(atomId) as number;
    added.push(...atomIds.values());
    unitBonds.forEach((bond) =>
      addBond(bond, getCopy(bond.begin), getCopy(bond.end), isMirrored),
    );
    join(end, getCopy(isTurned ? last.inside : first.inside), isMirrored);
    end = getCopy(isTurned ? first.inside : last.inside);

    outerGroupIds.forEach((id) =>
      atomIds.forEach((copyId) => steps.run(new SGroupAtomAdd(id, copyId))),
    );
    innerGroups.forEach((group) =>
      copyGroup(steps, struct.sgroups.newId(), group, atomIds, place),
    );
    unitAtoms.forEach(({ atomId, atom }) => {
      steps.action.mergeWith(
        fromRGroupAttachmentPointAddition(
          restruct,
          atom.attachmentPoints,
          getCopy(atomId),
        ),
      );
      if (struct.frags.get(atom.fragment)?.stereoAtoms.includes(atomId)) {
        steps.run(new FragmentAddStereoAtom(atom.fragment, getCopy(atomId)));
      }
    });
  }

  if (isFlipping && count % 2 === 0) {
    // The last one ends with what was its beginning.
    addPlacing(getTurned(after, [before[1], before[0]]));
  }
  moveTail(steps, struct, tail, place, isMirrored);
  join(end, last.outside, isMirrored);
  steps.run(new CalcImplicitH([...unit, ...added, last.outside]));
  steps.run(new FragmentStereoFlag(unitAtoms[0].atom.fragment));
  steps.action.operations.reverse();
  return steps.action;
}

/** What comes after the unit goes to the end of the last one. */
function moveTail(
  steps: Steps,
  struct: Struct,
  tail: Set<number>,
  place: (position: Vec2) => Vec2,
  isMirrored: boolean,
) {
  const getShift = (position: Vec2) => Vec2.diff(place(position), position);
  const arrows = getArrowsAfterMove(struct, tail, new Set(), place, isMirrored);
  arrows.forEach((form, id) => steps.run(new RxnArrowReshape(id, form)));

  tail.forEach((atomId) => {
    const atom = struct.atoms.get(atomId);
    if (atom) steps.run(new AtomMove(atomId, getShift(atom.pp)));
  });
  struct.sgroups.forEach(({ atoms, pp }, id) => {
    if (pp && atoms.every((atomId) => tail.has(atomId))) {
      steps.run(new SGroupDataMove(id, getShift(pp)));
    }
  });
  if (isMirrored) {
    const bondIds = [...struct.bonds.entries()]
      .filter(([, { begin }]) => tail.has(begin))
      .map(([id]) => id);
    const flipping = new Action();
    flipBonds(bondIds, struct, flipping);
    flipping.operations.forEach((operation) => steps.run(operation));
  }
}
