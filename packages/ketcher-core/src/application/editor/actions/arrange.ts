import type { ReStruct } from 'application/render';
import { type Struct, Vec2 } from 'domain/entities';
import { followHeldArrows, getHeldArrowIds } from 'domain/entities/heldArrow';
import { getMolecules } from 'domain/entities/polymerChain';
import { IMAGE_KEY, MULTITAIL_ARROW_KEY } from 'domain/constants';
import { Action } from './action';
import { fromMultipleMove } from './fragment';
import { fromArrowsReshaping } from './reaction';

export const ARRANGEMENTS = [
  'left',
  'center',
  'right',
  'top',
  'middle',
  'bottom',
  // Even gaps from left to right, and from top to bottom
  'across',
  'down',
] as const;

export type Arrangement = (typeof ARRANGEMENTS)[number];

const OBJECT_KEYS = [
  'rxnArrows',
  'rxnPluses',
  'simpleObjects',
  'texts',
  IMAGE_KEY,
  MULTITAIL_ARROW_KEY,
] as const;

type ArrangeableKey = 'atoms' | 'bonds' | (typeof OBJECT_KEYS)[number];
type ArrangeableItems = Partial<Record<ArrangeableKey, number[]>>;

/** What moves as one: a whole molecule, an arrow, a text... */
interface Piece {
  items: ArrangeableItems;
  min: Vec2;
  max: Vec2;
}

const isDistribution = (how: Arrangement) => how === 'across' || how === 'down';

/** How many pieces an arrangement takes. */
export const getLeastPieces = (how: Arrangement) =>
  isDistribution(how) ? 3 : 2;

function getObjectPoints(
  struct: Struct,
  key: (typeof OBJECT_KEYS)[number],
  id: number,
): Vec2[] {
  switch (key) {
    case 'rxnArrows':
      return struct.rxnArrows.get(id)?.pos ?? [];
    case 'rxnPluses': {
      const plus = struct.rxnPluses.get(id);
      return plus ? [plus.pp] : [];
    }
    case 'simpleObjects':
      return struct.simpleObjects.get(id)?.pos ?? [];
    case 'texts': {
      const text = struct.texts.get(id);
      return text ? [text.position, ...text.pos] : [];
    }
    case IMAGE_KEY: {
      const image = struct.images.get(id);
      return image ? Object.values(image.getReferencePositions()) : [];
    }
    default: {
      const arrow = struct.multitailArrows.get(id);
      return arrow
        ? Object.values(arrow.getReferencePositions()).flatMap((position) =>
            position instanceof Vec2 ? [position] : [...position.values()],
          )
        : [];
    }
  }
}

export function getPieces(struct: Struct, selection: ArrangeableItems) {
  const pieces: Piece[] = [];
  const addPiece = (items: ArrangeableItems, points: Vec2[]) => {
    if (points.length > 0) {
      pieces.push({
        items,
        min: points.reduce((min, point) => Vec2.min(min, point)),
        max: points.reduce((max, point) => Vec2.max(max, point)),
      });
    }
  };

  const selectedAtoms = new Set(selection.atoms);
  selection.bonds?.forEach((bondId) => {
    const bond = struct.bonds.get(bondId);
    if (bond) selectedAtoms.add(bond.begin).add(bond.end);
  });
  getMolecules(struct)
    .filter((molecule) => molecule.some((atomId) => selectedAtoms.has(atomId)))
    .forEach((atoms) =>
      addPiece(
        { atoms },
        atoms.flatMap((atomId) => struct.atoms.get(atomId)?.pp ?? []),
      ),
    );

  // Arrows that hold on to a molecule go along with it.
  const heldArrows = getHeldArrowIds(struct);
  OBJECT_KEYS.forEach((key) =>
    selection[key]
      ?.filter((id) => key !== 'rxnArrows' || !heldArrows.has(id))
      .forEach((id) =>
        addPiece({ [key]: [id] }, getObjectPoints(struct, key, id)),
      ),
  );
  return pieces;
}

function getAlignment(
  how: Arrangement,
  piece: Piece,
  min: Vec2,
  max: Vec2,
): Vec2 {
  switch (how) {
    case 'left':
      return new Vec2(min.x - piece.min.x, 0);
    case 'center':
      return new Vec2((min.x + max.x - piece.min.x - piece.max.x) / 2, 0);
    case 'right':
      return new Vec2(max.x - piece.max.x, 0);
    case 'top':
      return new Vec2(0, min.y - piece.min.y);
    case 'middle':
      return new Vec2(0, (min.y + max.y - piece.min.y - piece.max.y) / 2);
    default:
      return new Vec2(0, max.y - piece.max.y);
  }
}

/** Puts whole molecules and other things in line, or at even distances. */
export function fromArrangement(
  restruct: ReStruct,
  selection: ArrangeableItems,
  how: Arrangement,
): Action {
  const action = new Action();
  const pieces = getPieces(restruct.molecule, selection);
  if (pieces.length < getLeastPieces(how)) {
    return action;
  }

  // On their way, molecules pass the arrows of others.
  const getArrows = followHeldArrows(restruct.molecule);
  const putArrows = () =>
    action.mergeWith(fromArrowsReshaping(restruct, getArrows()));
  const min = pieces.map((piece) => piece.min).reduce((a, b) => Vec2.min(a, b));
  const max = pieces.map((piece) => piece.max).reduce((a, b) => Vec2.max(a, b));
  const move = (piece: Piece, shift: Vec2) =>
    action.mergeWith(fromMultipleMove(restruct, piece.items, shift));

  if (!isDistribution(how)) {
    pieces.forEach((piece) => move(piece, getAlignment(how, piece, min, max)));
    return putArrows();
  }

  const axis = how === 'across' ? 'x' : 'y';
  const getSize = (piece: Piece) => piece.max[axis] - piece.min[axis];
  const taken = pieces.reduce((sum, piece) => sum + getSize(piece), 0);
  const gap = (max[axis] - min[axis] - taken) / (pieces.length - 1);
  let position = min[axis];
  [...pieces]
    .sort((a, b) => a.min[axis] + a.max[axis] - (b.min[axis] + b.max[axis]))
    .forEach((piece) => {
      const shift = position - piece.min[axis];
      move(piece, axis === 'x' ? new Vec2(shift, 0) : new Vec2(0, shift));
      position += getSize(piece) + gap;
    });
  return putArrows();
}
