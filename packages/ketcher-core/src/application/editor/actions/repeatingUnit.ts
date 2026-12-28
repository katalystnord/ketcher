import {
  type BracketShape,
  getUnitBetweenBonds,
} from 'domain/entities/repeatingUnit';
import { SGroup } from 'domain/entities/sgroup';
import type Restruct from 'application/render/restruct/restruct';
import { xor } from 'lodash';
import {
  SGroupAddToHierarchy,
  SGroupAtomAdd,
  SGroupAtomsReplace,
  SGroupAttribute,
  SGroupCreate,
} from '../operations';
import { Action } from './action';
import { fromSgroupAttributes } from './sgroup';

/**
 * Puts brackets of this shape around a repeating unit. When they are there
 * already only their shape changes. Unlike with the S-group dialog, the atoms
 * next to the unit stay what they are: they are the end groups.
 */
export function fromRepeatingUnitAddition(
  restruct: Restruct,
  atoms: number[],
  shape: BracketShape,
): Action {
  const { sgroups } = restruct.molecule;
  const existingId = sgroups.find(
    (_, { type, atoms: groupAtoms }) =>
      type === SGroup.TYPES.SRU && xor(groupAtoms, atoms).length === 0,
  );
  if (existingId !== null) {
    return fromSgroupAttributes(restruct, existingId, { brackets: shape });
  }

  const id = sgroups.newId();
  const action = new Action();
  action.addOp(new SGroupCreate(id, SGroup.TYPES.SRU));
  atoms.forEach((atomId) => action.addOp(new SGroupAtomAdd(id, atomId)));
  action.addOp(new SGroupAddToHierarchy(id));
  action.addOp(new SGroupAttribute(id, 'subscript', 'n'));
  action.addOp(new SGroupAttribute(id, 'brackets', shape));
  return action.perform(restruct);
}

/** Changes which atoms a group has; the group itself stays the same one. */
export function fromSgroupAtomsChange(
  restruct: Restruct,
  sgroupId: number,
  atoms: number[],
): Action {
  const action = new Action();
  action.addOp(new SGroupAtomsReplace(sgroupId, atoms));
  return action.perform(restruct);
}

/** The atoms of a unit after its bracket went from one bond to another. */
export function getUnitWithMovedBracket(
  restruct: Restruct,
  sgroupId: number,
  fromBondId: number,
  toBondId: number,
): number[] | null {
  const struct = restruct.molecule;
  const atoms = new Set(struct.sgroups.get(sgroupId)?.atoms ?? []);
  const otherBonds = [
    ...struct.bonds.filter(
      (bondId, { begin, end }) =>
        atoms.has(begin) !== atoms.has(end) && bondId !== fromBondId,
    ),
  ];
  if (otherBonds.length !== 1) {
    return null;
  }

  const [otherBondId, { begin, end }] = otherBonds[0];
  return getUnitBetweenBonds(
    struct,
    otherBondId,
    toBondId,
    atoms.has(begin) ? begin : end,
  );
}
