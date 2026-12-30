import type { BracketShape } from 'domain/entities/repeatingUnit';
import { SGroup } from 'domain/entities/sgroup';
import {
  getAtomsBondedTo,
  getGroupsWithNewIons,
} from 'domain/entities/unitIons';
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
    // Ions in it do not make it another one.
    (_, sgroup) =>
      sgroup.type === SGroup.TYPES.SRU &&
      xor(getAtomsBondedTo(restruct.molecule, sgroup, atoms), atoms).length ===
        0,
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

// The atoms and groups of the same step have to be there first, which is up to a
// priority of 110.
const AFTER_ALL_OTHERS = 200;

/**
 * Gives ions that lie next to an opposite charge in a repeating unit to that
 * unit. This is for the end of any change; it can be a part of the same step.
 */
export function fromIonsJoiningUnits(restruct: Restruct): Action {
  const action = new Action();
  getGroupsWithNewIons(restruct.molecule).forEach((atoms, sgroupId) => {
    action.addOp(new SGroupAtomsReplace(sgroupId, atoms, [], AFTER_ALL_OTHERS));
  });
  return action.perform(restruct);
}
