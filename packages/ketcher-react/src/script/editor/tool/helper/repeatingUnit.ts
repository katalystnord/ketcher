import {
  checkOverlapping,
  fromRepeatingUnitAddition,
  getUnitBetweenBonds,
} from 'ketcher-core';
import type { Editor } from '../../Editor';

export const NO_UNIT_MESSAGE =
  'These two bonds do not enclose a repeating unit.';
export const OVERLAP_MESSAGE = 'Partial S-group overlapping is not allowed.';

/**
 * The part of the S-group tool for repeating units. Two clicks on bonds put a
 * pair of brackets on them, and so does a drag from one bond to the other. Two
 * clicks on the same bond open the dialog for it.
 */
export class RepeatingUnitHelper {
  private firstBondId: number | null = null;
  private pressedBondId: number | null = null;

  constructor(
    private readonly editor: Editor,
    private readonly openDialogForBond: (bondId: number) => void,
  ) {}

  private get struct() {
    return this.editor.render.ctab.molecule;
  }

  /** Puts brackets on two selected bonds, if that is all there is selected. */
  addToSelectedBonds(): boolean {
    const { atoms, bonds } = this.editor.selection() ?? {};
    if (atoms?.length || bonds?.length !== 2) {
      return false;
    }
    const unit = getUnitBetweenBonds(this.struct, bonds[0], bonds[1]);
    if (!unit) {
      return false;
    }
    this.editor.selection(null);
    this.addUnit(unit);
    return true;
  }

  pressBond(bondId: number) {
    this.pressedBondId = bondId;
  }

  /** Returns whether a bond was pressed, so that all is done. */
  mouseup(event: PointerEvent): boolean {
    const { pressedBondId } = this;
    this.pressedBondId = null;
    if (pressedBondId === null) {
      this.firstBondId = null;
      return false;
    }

    const bondId = this.editor.findItem(event, ['bonds'])?.id;
    if (bondId !== undefined) {
      if (bondId !== pressedBondId) {
        // From one bond to the other does for two clicks.
        this.firstBondId = pressedBondId;
      }
      this.pickBond(bondId);
    }
    return true;
  }

  mouseleave() {
    // The cursor may come back with the button up.
    this.pressedBondId = null;
  }

  cancel() {
    this.pressedBondId = null;
    this.firstBondId = null;
  }

  private setFirstBond(bondId: number | null) {
    this.firstBondId = bondId;
    this.editor.selection(bondId === null ? null : { bonds: [bondId] });
  }

  private pickBond(bondId: number) {
    const { firstBondId } = this;
    if (firstBondId === null || !this.struct.bonds.has(firstBondId)) {
      this.setFirstBond(bondId);
      return;
    }

    this.setFirstBond(null);
    if (firstBondId === bondId) {
      this.openDialogForBond(bondId);
      return;
    }
    const atoms = getUnitBetweenBonds(this.struct, firstBondId, bondId);
    if (atoms) {
      this.addUnit(atoms);
    } else {
      this.refuse(NO_UNIT_MESSAGE);
    }
  }

  private addUnit(atoms: number[]) {
    if (checkOverlapping(this.struct, 'common', atoms)) {
      this.refuse(OVERLAP_MESSAGE);
      return;
    }
    this.editor.update(
      fromRepeatingUnitAddition(this.editor.render.ctab, atoms),
    );
  }

  private refuse(message: string) {
    this.editor.errorHandler?.(message);
  }
}
