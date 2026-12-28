import {
  type BracketShape,
  CoordinateTransformation,
  Pile,
  canHaveBracketShape,
  checkOverlapping,
  fromRepeatingUnitAddition,
  fromSgroupAtomsChange,
  fromSgroupAttributes,
  getDistanceToBracket,
  getUnitBetweenBonds,
  getUnitBrackets,
  getUnitWithMovedBracket,
  isRepeatingUnit,
  SGroup,
  Vec2,
} from 'ketcher-core';
import type { Editor } from '../Editor';
import type { Tool } from './Tool';
import type { ClosestItemWithMap } from '../shared/closest.types';

export const NO_UNIT_MESSAGE =
  'These two bonds do not enclose a repeating unit.';
export const OVERLAP_MESSAGE = 'Partial S-group overlapping is not allowed.';

const searchMaps = ['bonds', 'sgroups'];

/**
 * Two clicks on bonds put a pair of brackets on them. A drag from one bond to
 * the other does so too, and so does a selection when the tool is chosen.
 * A click on a bracket gives it the shape of the tool, and a drag takes it to
 * another bond.
 */
class RepeatingUnitTool implements Tool {
  private readonly editor: Editor;
  private readonly shape: BracketShape;
  private firstBondId: number | null = null;
  private pressed: ClosestItemWithMap | null = null;
  private pressedBracketBondId: number | null = null;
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
    const isBracketDragged = this.pressedBracketBondId !== null;
    const item = isBracketDragged
      ? this.editor.findItem(event, ['bonds'])
      : this.find(event);
    this.editor.hover(item, null, event);
  }

  mousedown(event: PointerEvent) {
    this.pressed = this.find(event);
    this.pressedBracketBondId =
      this.pressed?.map === 'sgroups'
        ? this.getBracketBond(this.pressed.id, event)
        : null;
  }

  mouseup(event: PointerEvent) {
    const { pressed, pressedBracketBondId } = this;
    this.pressed = null;
    this.pressedBracketBondId = null;
    if (!pressed) {
      this.setFirstBond(null);
      return;
    }

    if (pressed.map === 'sgroups') {
      const bondId = this.findBond(event);
      const isMoved =
        pressedBracketBondId !== null &&
        bondId !== null &&
        bondId !== pressedBracketBondId &&
        this.find(event)?.map !== 'sgroups';
      if (isMoved) {
        this.moveBracket(pressed.id, pressedBracketBondId, bondId);
      } else if (this.find(event)?.id === pressed.id) {
        this.changeShape(pressed.id);
      }
      return;
    }

    const bondId = this.findBond(event);
    if (bondId === null) {
      return;
    }
    if (bondId !== pressed.id) {
      // From one bond to the other does for two clicks.
      this.firstBondId = pressed.id;
    }
    this.pickBond(bondId);
  }

  mouseleave() {
    this.pressed = null;
    this.pressedBracketBondId = null;
  }

  cancel() {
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

  private moveBracket(sgroupId: number, fromBondId: number, toBondId: number) {
    const restruct = this.editor.render.ctab;
    const atoms = getUnitWithMovedBracket(
      restruct,
      sgroupId,
      fromBondId,
      toBondId,
    );
    if (!atoms) {
      this.refuse(NO_UNIT_MESSAGE);
    } else if (this.overlapsOthers(sgroupId, atoms)) {
      this.refuse(OVERLAP_MESSAGE);
    } else {
      this.editor.hover(null);
      this.editor.update(fromSgroupAtomsChange(restruct, sgroupId, atoms));
    }
  }

  /** Whether another group would have only a part of these atoms. */
  private overlapsOthers(sgroupId: number, atoms: number[]): boolean {
    const unit = new Pile(atoms);
    return [...this.struct.sgroups.values()].some((other) => {
      if (other.id === sgroupId || SGroup.isDataSGroup(other)) {
        return false;
      }
      const common = other.atoms.filter((atomId) => unit.has(atomId)).length;
      return common > 0 && common < Math.min(unit.size, other.atoms.length);
    });
  }

  /** The bond that the bracket under the cursor sits on. */
  private getBracketBond(sgroupId: number, event: PointerEvent): number | null {
    const { struct } = this;
    const sgroup = struct.sgroups.get(sgroupId);
    const brackets = sgroup && getUnitBrackets(struct, sgroup);
    if (!brackets || !isRepeatingUnit(struct, sgroup.atoms)) {
      return null;
    }

    const position = CoordinateTransformation.pageToModel(
      event,
      this.editor.render,
    );
    const [{ center }] = [...brackets].sort(
      (a, b) =>
        getDistanceToBracket(a, position) - getDistanceToBracket(b, position),
    );
    const atoms = new Pile(sgroup.atoms);
    const crossingBonds = [...struct.bonds.entries()].filter(
      ([, { begin, end }]) => atoms.has(begin) !== atoms.has(end),
    );
    const [closest] = crossingBonds
      .map(([bondId, bond]) => ({
        bondId,
        distance: Vec2.dist(bond.getCenter(struct), center),
      }))
      .sort((a, b) => a.distance - b.distance);
    return closest?.bondId ?? null;
  }

  private refuse(message: string) {
    this.editor.errorHandler?.(message);
  }
}

export default RepeatingUnitTool;
