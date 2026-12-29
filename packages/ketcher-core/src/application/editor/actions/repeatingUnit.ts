import { BRACKETS_ON_BONDS } from 'domain/entities/repeatingUnit';
import { SGroup } from 'domain/entities/sgroup';
import type Restruct from 'application/render/restruct/restruct';
import { xor } from 'lodash';
import {
  SGroupAddToHierarchy,
  SGroupAtomAdd,
  SGroupAttribute,
  SGroupCreate,
} from '../operations';
import { Action } from './action';
import { fromSgroupAttributes } from './sgroup';

/**
 * Makes a repeating unit with its brackets on the bonds next to it. When there
 * is one with these atoms, only its brackets move. Unlike with the S-group
 * dialog, the atoms next to the unit stay what they are: they are the end groups.
 */
export function fromRepeatingUnitAddition(
  restruct: Restruct,
  atoms: number[],
): Action {
  const { sgroups } = restruct.molecule;
  const existingId = sgroups.find(
    (_, { type, atoms: groupAtoms }) =>
      type === SGroup.TYPES.SRU && xor(groupAtoms, atoms).length === 0,
  );
  if (existingId !== null) {
    return fromSgroupAttributes(restruct, existingId, {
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
  return action.perform(restruct);
}
