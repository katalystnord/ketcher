import {
  type BracketShape,
  CoordinateTransformation,
  canHaveBracketShape,
  checkOverlapping,
  fromRepeatingUnitAddition,
  fromSgroupAttributes,
  getUnitBetweenBonds,
  isRepeatingUnit,
  SGroup,
} from 'ketcher-core';
import type { Editor } from '../Editor';
import type { Tool } from './Tool';
import SGroupTool from './sgroup';
import { isOnSubscript } from '../shared/closest';
import type { ClosestItemWithMap } from '../shared/closest.types';
import {
  type BracketAtCursor,
  BracketDrag,
  findBracket,
} from '../shared/unitBracket';

export const NO_UNIT_MESSAGE =
  'These two bonds do not enclose a repeating unit.';
export const OVERLAP_MESSAGE = 'Partial S-group overlapping is not allowed.';

const searchMaps = ['bonds', 'sgroups'];

/**
 * Two clicks on bonds put a pair of brackets on them. A drag from one bond to
 * the other does so too, and so does a selection when the tool is chosen.
 * A click on a bracket gives it the shape of the tool, and a drag takes it to
 * another bond. A click on the n is to change it.
 */
class RepeatingUnitTool implements Tool {
  private readonly editor: Editor;
  private readonly shape: BracketShape;
  private firstBondId: number | null = null;
  private pressed: ClosestItemWithMap | null = null;
  private pressedBracket: BracketAtCursor | null = null;
  private bracketDrag: BracketDrag | null = null;
  isNotActiveTool: boolean | undefined;

  constructor(editor: Editor, shape: BracketShape) {
    this.editor = editor;
    this.shape = shape;

    const atoms = this.getSelectedUnit();
    this.editor.selection(null);
    if (atoms) {
      this.addUnit(atoms);
      this.isNotActiveTool = true;
    }
  }

  private get struct() {
    return this.editor.render.ctab.molecule;
  }

  private getSelectedUnit(): number[] | null {
    const { atoms, bonds } = this.editor.selection() ?? {};
    if (atoms?.length) {
      return isRepeatingUnit(this.struct, atoms) ? atoms : null;
    }
    return bonds?.length === 2
      ? getUnitBetweenBonds(this.struct, bonds[0], bonds[1])
      : null;
  }

  private find(event: PointerEvent): ClosestItemWithMap | null {
    const item = this.editor.findItem(event, searchMaps);
    if (item?.map !== 'sgroups') {
      return item;
    }
    const sgroup = this.struct.sgroups.get(item.id);
    return sgroup && canHaveBracketShape(sgroup) ? item : null;
  }

  private findBond(event: PointerEvent): number | null {
    return this.editor.findItem(event, ['bonds'])?.id ?? null;
  }

  mousemove(event: PointerEvent) {
    if (this.bracketDrag) {
      this.editor.hover(null);
      this.bracketDrag.move(event);
      return;
    }
    const item = this.find(event);
    const bracket = findBracket(this.editor, event, item);
    this.editor.hover(
      bracket ? { map: 'sgroups', id: bracket.sgroupId } : item,
      null,
      event,
    );
  }

  mousedown(event: PointerEvent) {
    this.pressed = this.find(event);
    this.pressedBracket = findBracket(this.editor, event, this.pressed);
    this.bracketDrag =
      this.pressedBracket &&
      new BracketDrag(this.editor, event, this.pressedBracket);
  }

  mouseup(event: PointerEvent) {
    const { pressed, pressedBracket, bracketDrag } = this;
    this.pressed = null;
    this.pressedBracket = null;
    this.bracketDrag = null;

    bracketDrag?.move(event);
    if (bracketDrag?.isMoved) {
      bracketDrag.finish();
      this.setFirstBond(null);
      return;
    }
    if (pressedBracket && !this.isForBond(pressed, pressedBracket)) {
      this.clickGroup(pressedBracket.sgroupId, event);
      return;
    }
    if (!pressed) {
      this.setFirstBond(null);
      return;
    }

    if (pressed.map === 'sgroups') {
      if (this.find(event)?.id === pressed.id) {
        this.clickGroup(pressed.id, event);
      }
      return;
    }

    const bondId = pressedBracket ? pressed.id : this.findBond(event);
    if (bondId === null) {
      return;
    }
    if (bondId !== pressed.id) {
      // From one bond to the other does for two clicks.
      this.firstBondId = pressed.id;
    }
    this.pickBond(bondId);
  }

  /**
   * Whether a click here is for the bond under the bracket: the next unit of a
   * chain can start where this one ends.
   */
  private isForBond(
    pressed: ClosestItemWithMap | null,
    { sgroupId, isAtBond }: BracketAtCursor,
  ): boolean {
    const { data } = this.struct.sgroups.get(sgroupId) ?? {};
    return (
      isAtBond &&
      pressed?.map === 'bonds' &&
      (this.firstBondId !== null || data?.brackets === this.shape)
    );
  }

  mouseleave() {
    // The cursor may come back with the button up, so it stays where it is.
    this.bracketDrag?.finish();
    this.pressed = null;
    this.pressedBracket = null;
    this.bracketDrag = null;
  }

  cancel() {
    this.bracketDrag?.cancel();
    this.mouseleave();
    this.setFirstBond(null);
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
    if (
      sgroup?.type === SGroup.TYPES.SRU &&
      isOnSubscript(this.struct, sgroup, position)
    ) {
      this.editor.hover(null);
      void SGroupTool.sgroupDialog(this.editor, sgroupId);
    } else {
      this.changeShape(sgroupId);
    }
  }

  private changeShape(sgroupId: number) {
    const sgroup = this.struct.sgroups.get(sgroupId);
    if (!sgroup || sgroup.data.brackets === this.shape) {
      return;
    }
    this.editor.hover(null);
    this.editor.update(
      fromSgroupAttributes(this.editor.render.ctab, sgroupId, {
        brackets: this.shape,
      }),
    );
  }

  private refuse(message: string) {
    this.editor.errorHandler?.(message);
  }
}

export default RepeatingUnitTool;
