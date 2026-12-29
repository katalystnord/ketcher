import type { BracketShape } from 'domain/entities/bracketShape';
import { BRACKETS_ON_BONDS } from 'domain/entities/repeatingUnit';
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
 * Makes a repeating unit with its brackets on the bonds next to it. When there
 * is one with these atoms, only its brackets change. Unlike with the S-group
 * dialog, the atoms next to the unit stay what they are: they are the end groups.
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
    return fromSgroupAttributes(restruct, existingId, {
      brackets: shape,
      bracketPlacement: BRACKETS_ON_BONDS,
    });
  }

  const id = sgroups.newId();
  const action = new Action();
  action.addOp(new SGroupCreate(id, SGroup.TYPES.SRU));
  atoms.forEach((atomId) => action.addOp(new SGroupAtomAdd(id, atomId)));
  action.addOp(new SGroupAddToHierarchy(id));
  action.addOp(new SGroupAttribute(id, 'subscript', 'n'));
  action.addOp(new SGroupAttribute(id, 'bracketPlacement', BRACKETS_ON_BONDS));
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
