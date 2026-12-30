import type { ReStruct } from 'application/render';
import { BaseOperation } from '../BaseOperation';
import { OperationType } from '../OperationType';

/**
 * Gives an S-group other atoms, along with its place in the hierarchy. It is
 * one operation, because an action sorts its operations by priority and that
 * would add the group to the hierarchy before it is taken out.
 */
export class SGroupAtomsReplace extends BaseOperation {
  constructor(
    private readonly sgroupId: number,
    private readonly atoms: readonly number[],
    private previousAtoms: readonly number[] = [],
    // Undoing goes the other way around: what was last is then first.
    priority = 0,
  ) {
    super(OperationType.S_GROUP_ATOMS_REPLACE, priority);
  }

  execute(restruct: ReStruct) {
    const struct = restruct.molecule;
    const sgroup = struct.sgroups.get(this.sgroupId);
    if (!sgroup) {
      return;
    }

    this.previousAtoms = [...sgroup.atoms];
    this.previousAtoms.forEach((atomId) => {
      struct.atoms.get(atomId)?.sgs.delete(this.sgroupId);
    });
    this.atoms.forEach((atomId) => {
      struct.atoms.get(atomId)?.sgs.add(this.sgroupId);
    });
    sgroup.atoms = [...this.atoms];

    struct.sGroupForest.remove(this.sgroupId);
    struct.sGroupForest.insert(sgroup);

    [...this.previousAtoms, ...this.atoms].forEach((atomId) =>
      BaseOperation.invalidateAtom(restruct, atomId),
    );
  }

  invert() {
    return new SGroupAtomsReplace(
      this.sgroupId,
      this.previousAtoms,
      this.atoms,
      -this.priority,
    );
  }
}
