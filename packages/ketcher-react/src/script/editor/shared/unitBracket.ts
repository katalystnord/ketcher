import {
  type Action,
  SGroup,
  Vec2,
  Pile,
  CoordinateTransformation,
  fromSgroupAtomsChange,
  getBracketShape,
  getDistanceToBracket,
  getKeptIons,
  getUnitBetweenBonds,
  getUnitBrackets,
  type Struct,
} from 'ketcher-core';
import type { Editor } from '../Editor';
import type { ClosestItemWithMap } from './closest.types';

const BRACKET_REACH = 0.25;
// Bonds to try, the nearest first, for a place that a bracket can go to.
const MAX_BONDS_TRIED = 20;

/** A bracket of a repeating unit that is under the cursor. */
export interface BracketAtCursor {
  sgroupId: number;
  // The bond it sits on, and its middle
  bondId: number;
  center: Vec2;
  isAtBond: boolean;
}

/** The bonds out of a unit, each with its atom inside, when there are two. */
function getBondsOut(struct: Struct, sgroup: SGroup) {
  const atoms = new Set(sgroup.atoms);
  const bonds = [...struct.bonds.entries()]
    .filter(([, { begin, end }]) => atoms.has(begin) !== atoms.has(end))
    .map(([bondId, { begin, end }]) => ({
      bondId,
      insideId: atoms.has(begin) ? begin : end,
    }));
  return bonds.length === 2 ? bonds : null;
}

/**
 * The bracket under the cursor, if nothing else is closer to it. Two units may
 * have a bracket at the same place: then it is that of the unit on this side.
 */
export function findBracket(
  editor: Editor,
  event: PointerEvent,
  other: ClosestItemWithMap | null,
  // Where a bracket crosses its bond, that may have to be reached beside it
  reachAtBond = BRACKET_REACH,
): BracketAtCursor | null {
  const struct = editor.render.ctab.molecule;
  const position = CoordinateTransformation.pageToModel(event, editor.render);
  let found: BracketAtCursor | null = null;
  let minDistance =
    other && !['bonds', 'sgroups', 'frags'].includes(other.map)
      ? other.dist
      : Infinity;

  struct.sgroups.forEach((sgroup, sgroupId) => {
    if (!getBracketShape(sgroup) || sgroup.isContracted()) return;
    const brackets = getUnitBrackets(struct, sgroup);

    brackets?.forEach((bracket) => {
      const { center, out } = bracket;
      const isAtBond = Vec2.dist(center, position) < BRACKET_REACH;
      const distance = getDistanceToBracket(bracket, position);
      const isOutside = Vec2.dot(Vec2.diff(position, center), out) > 0;
      const compared = distance + (isOutside ? 1e-3 : 0);
      if (
        distance >= (isAtBond ? reachAtBond : BRACKET_REACH) ||
        compared >= minDistance
      ) {
        return;
      }
      const [closest] = (getBondsOut(struct, sgroup) ?? [])
        .map(({ bondId }) => ({
          bondId,
          away: Vec2.dist(
            struct.bonds.get(bondId)?.getCenter(struct) ?? center,
            center,
          ),
        }))
        .sort((a, b) => a.away - b.away);
      if (closest) {
        found = { sgroupId, bondId: closest.bondId, center, isAtBond };
        minDistance = compared;
      }
    });
  });
  return found;
}

/** Whether another group would have only a part of these atoms. */
function overlapsOthers(struct: Struct, sgroupId: number, atoms: number[]) {
  const unit = new Pile(atoms);
  return [...struct.sgroups.values()].some((other) => {
    if (other.id === sgroupId || SGroup.isDataSGroup(other)) {
      return false;
    }
    const common = other.atoms.filter((atomId) => unit.has(atomId)).length;
    return common > 0 && common < Math.min(unit.size, other.atoms.length);
  });
}

/**
 * Takes a bracket along with the cursor. It is always on a bond, the nearest
 * of those that it can sit on, so it can be let go anywhere.
 */
export class BracketDrag {
  private readonly editor: Editor;
  private readonly bracket: BracketAtCursor;
  private readonly start: Vec2;
  // The bond of the other bracket, and its atom in the unit
  private readonly fixedBondId: number | null;
  private readonly insideId: number | undefined;
  private readonly startAtoms: number[];
  private readonly units = new Map<number, number[] | null>();
  private bondId: number;
  private action: Action | null = null;

  constructor(editor: Editor, event: PointerEvent, bracket: BracketAtCursor) {
    this.editor = editor;
    this.bracket = bracket;
    this.bondId = bracket.bondId;
    this.start = CoordinateTransformation.pageToModel(event, editor.render);

    const { struct } = this;
    const sgroup = struct.sgroups.get(bracket.sgroupId);
    const fixed = (sgroup && getBondsOut(struct, sgroup))?.find(
      ({ bondId }) => bondId !== bracket.bondId,
    );
    this.fixedBondId = fixed?.bondId ?? null;
    this.insideId = fixed?.insideId;
    this.startAtoms = [...(sgroup?.atoms ?? [])];
  }

  private get struct() {
    return this.editor.render.ctab.molecule;
  }

  /** Whether the bracket is now on another bond than it was. */
  get isMoved(): boolean {
    return this.action !== null;
  }

  move(event: PointerEvent) {
    const cursor = CoordinateTransformation.pageToModel(
      event,
      this.editor.render,
    );
    const target = this.findBond(
      this.bracket.center.add(Vec2.diff(cursor, this.start)),
    );
    if (target === null || target === this.bondId) return;

    this.undo();
    this.bondId = target;
    const atoms = this.getUnit(target);
    if (atoms && target !== this.bracket.bondId) {
      this.action = fromSgroupAtomsChange(
        this.editor.render.ctab,
        this.bracket.sgroupId,
        atoms,
      );
      this.editor.update(this.action, true);
    } else {
      this.editor.render.update(false, null);
    }
  }

  /** Lets go of the bracket, as one step to undo. */
  finish() {
    if (this.action) {
      this.editor.update(this.action);
      this.action = null;
    }
  }

  cancel() {
    if (this.action) {
      this.undo();
      this.editor.render.update(false, null);
    }
    this.bondId = this.bracket.bondId;
  }

  private undo() {
    this.action?.perform(this.editor.render.ctab);
    this.action = null;
  }

  private findBond(position: Vec2): number | null {
    const { struct } = this;
    const nearest = [...struct.bonds.entries()]
      .map(([bondId, bond]) => ({
        bondId,
        distance: Vec2.dist(bond.getCenter(struct), position),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_BONDS_TRIED)
      .find(({ bondId }) => this.getUnit(bondId) !== null);
    return nearest?.bondId ?? null;
  }

  /** The atoms of the unit with the bracket on this bond. */
  private getUnit(bondId: number): number[] | null {
    let atoms = this.units.get(bondId);
    if (atoms === undefined) {
      atoms =
        this.fixedBondId === null
          ? null
          : getUnitBetweenBonds(
              this.struct,
              this.fixedBondId,
              bondId,
              this.insideId,
            );
      if (
        atoms &&
        bondId !== this.bracket.bondId &&
        overlapsOthers(this.struct, this.bracket.sgroupId, atoms)
      ) {
        atoms = null;
      }
      if (atoms) {
        const { struct, startAtoms } = this;
        atoms = [...atoms, ...getKeptIons(struct, startAtoms, atoms)];
      }
      this.units.set(bondId, atoms);
    }
    return atoms;
  }
}
