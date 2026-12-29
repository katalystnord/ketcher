import {
  type BracketShape,
  CoordinateTransformation,
  checkOverlapping,
  fromRepeatingUnitAddition,
  fromSgroupAttributes,
  getBracketShape,
  getUnitBetweenBonds,
  SGroup,
} from 'ketcher-core';
import type { Editor } from '../../Editor';
import { isOnSubscript } from '../../shared/closest';
import type { ClosestItemWithMap } from '../../shared/closest.types';
import {
  type BracketAtCursor,
  BracketDrag,
  findBracket,
} from '../../shared/unitBracket';

export const NO_UNIT_MESSAGE =
  'These two bonds do not enclose a repeating unit.';
export const OVERLAP_MESSAGE = 'Partial S-group overlapping is not allowed.';

interface Dialogs {
  openForBond: (bondId: number) => void;
  openForGroup: (sgroupId: number) => void;
}

/**
 * The part of the S-group tool for repeating units. Two clicks on bonds put a
 * pair of brackets on them, and so does a drag from one bond to the other. Two
 * clicks on the same bond open the dialog for it. A bracket can be dragged to
 * another bond, and a click on one gives it the shape of the tool, or opens
 * the dialog when it has that already.
 */
export class RepeatingUnitHelper {
  private firstBondId: number | null = null;
  private pressedBondId: number | null = null;
  private pressedBracket: BracketAtCursor | null = null;
  private bracketDrag: BracketDrag | null = null;

  constructor(
    private readonly editor: Editor,
    private readonly shape: BracketShape,
    private readonly dialogs: Dialogs,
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

  pressBracket(event: PointerEvent, item: ClosestItemWithMap | null): boolean {
    this.release();
    this.pressedBracket = findBracket(this.editor, event, item);
    if (!this.pressedBracket) {
      return false;
    }
    this.bracketDrag = new BracketDrag(this.editor, event, this.pressedBracket);
    return true;
  }

  pressBond(bondId: number) {
    this.pressedBondId = bondId;
  }

  mousemove(event: PointerEvent, item: ClosestItemWithMap | null): boolean {
    if (this.bracketDrag) {
      this.editor.hover(null);
      this.bracketDrag.move(event);
      return true;
    }
    const bracket = findBracket(this.editor, event, item);
    if (bracket) {
      this.editor.hover({ map: 'sgroups', id: bracket.sgroupId }, null, event);
    }
    return bracket !== null;
  }

  /** Returns whether a bond or bracket was pressed, so that all is done. */
  mouseup(event: PointerEvent): boolean {
    const { pressedBondId, pressedBracket, bracketDrag } = this;
    this.release();

    if (pressedBracket) {
      bracketDrag?.move(event);
      if (bracketDrag?.isMoved) {
        bracketDrag.finish();
        this.setFirstBond(null);
      } else if (this.isForBond(pressedBracket)) {
        this.pickBond(pressedBracket.bondId, pressedBracket.sgroupId);
      } else {
        this.clickGroup(pressedBracket.sgroupId, event);
      }
      return true;
    }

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
    // The cursor may come back with the button up, so it stays where it is.
    this.bracketDrag?.finish();
    this.release();
  }

  cancel() {
    this.bracketDrag?.cancel();
    this.release();
    this.firstBondId = null;
  }

  private release() {
    this.pressedBondId = null;
    this.pressedBracket = null;
    this.bracketDrag = null;
  }

  /**
   * Whether a click here is for the bond under the bracket: the next unit of a
   * chain can start where this one ends.
   */
  private isForBond({ sgroupId, isAtBond }: BracketAtCursor): boolean {
    const sgroup = this.struct.sgroups.get(sgroupId);
    return isAtBond && (this.firstBondId !== null || this.isInOurShape(sgroup));
  }

  private isInOurShape(sgroup?: SGroup): boolean {
    return sgroup !== undefined && getBracketShape(sgroup) === this.shape;
  }

  private setFirstBond(bondId: number | null) {
    this.firstBondId = bondId;
    this.editor.selection(bondId === null ? null : { bonds: [bondId] });
  }

  private pickBond(bondId: number, sgroupId?: number) {
    const { firstBondId } = this;
    if (firstBondId === null || !this.struct.bonds.has(firstBondId)) {
      this.setFirstBond(bondId);
      return;
    }

    this.setFirstBond(null);
    if (firstBondId === bondId) {
      if (sgroupId === undefined) {
        this.dialogs.openForBond(bondId);
      } else {
        this.dialogs.openForGroup(sgroupId);
      }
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
      fromRepeatingUnitAddition(this.editor.render.ctab, atoms, this.shape),
    );
  }

  private clickGroup(sgroupId: number, event: PointerEvent) {
    const sgroup = this.struct.sgroups.get(sgroupId);
    const position = CoordinateTransformation.pageToModel(
      event,
      this.editor.render,
    );
    const isLabelClicked =
      sgroup?.type === SGroup.TYPES.SRU &&
      isOnSubscript(this.struct, sgroup, position);

    this.setFirstBond(null);
    this.editor.hover(null);
    if (isLabelClicked || this.isInOurShape(sgroup)) {
      this.dialogs.openForGroup(sgroupId);
    } else {
      this.editor.update(
        fromSgroupAttributes(this.editor.render.ctab, sgroupId, {
          brackets: this.shape,
        }),
      );
    }
  }

  private refuse(message: string) {
    this.editor.errorHandler?.(message);
  }
}
