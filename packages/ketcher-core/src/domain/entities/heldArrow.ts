import { getVisiblePosition } from './repeatingUnit';
import { RxnArrow } from './rxnArrow';
import type { Struct } from './struct';
import { Vec2 } from './vec2';

/**
 * Curved arrows, as mechanisms are drawn with, hold on to the atom or bond that
 * they start or end at. Nothing is kept about that: an end that is near one is
 * held by it, so files stay as they are.
 */

export interface ArrowHolder {
  map: 'atoms' | 'bonds';
  id: number;
}

/** What an arrow becomes: its two ends, and how far it bends to which side. */
export interface ArrowForm {
  pos: Vec2[];
  height?: number;
}

type Move = (position: Vec2) => Vec2;

// How near the end of an arrow has to be to an atom, or the middle of a bond
const REACH = 0.45;

/** The point of an atom or bond that arrows hold on to. */
function getHoldPoint(struct: Struct, { map, id }: ArrowHolder): Vec2 | null {
  if (map === 'atoms') {
    return struct.atoms.has(id) ? getVisiblePosition(struct, id) : null;
  }
  const bond = struct.bonds.get(id);
  if (!bond || !struct.atoms.has(bond.begin) || !struct.atoms.has(bond.end)) {
    return null;
  }
  return Vec2.centre(
    getVisiblePosition(struct, bond.begin),
    getVisiblePosition(struct, bond.end),
  );
}

interface HoldPoint extends ArrowHolder {
  point: Vec2;
}

/** All there is to hold on to. The preview of a template is not there yet. */
function getHoldPoints(struct: Struct): HoldPoint[] {
  const points = new Map<number, Vec2>();
  struct.atoms.forEach((atom, id) => {
    if (!atom.isPreview) points.set(id, getVisiblePosition(struct, id));
  });
  const result: HoldPoint[] = [...points].map(([id, point]) => ({
    map: 'atoms',
    id,
    point,
  }));
  struct.bonds.forEach(({ begin, end }, id) => {
    const [from, to] = [points.get(begin), points.get(end)];
    if (from && to) {
      result.push({ map: 'bonds', id, point: Vec2.centre(from, to) });
    }
  });
  return result;
}

function getNearest(points: HoldPoint[], position: Vec2): ArrowHolder | null {
  let holder: ArrowHolder | null = null;
  let least = REACH;
  points.forEach(({ map, id, point }) => {
    const distance = Vec2.dist(point, position);
    if (distance < least) {
      least = distance;
      holder = { map, id };
    }
  });
  return holder;
}

const isCurved = (arrow: RxnArrow) => RxnArrow.isElliptical(arrow);

const hasCurvedArrows = (struct: Struct) =>
  [...struct.rxnArrows.values()].some(isCurved);

/** The atom or bond that the end of a curved arrow would hold on to here. */
export function getArrowHolder(
  struct: Struct,
  position: Vec2,
): ArrowHolder | null {
  return getNearest(getHoldPoints(struct), position);
}

/**
 * Where the end of a curved arrow goes that is let go here: on the middle of a
 * bond, but beside an atom, whose label it must not cover.
 */
export function getArrowSpot(struct: Struct, position: Vec2): Vec2 {
  const holder = getArrowHolder(struct, position);
  const point = holder?.map === 'bonds' ? getHoldPoint(struct, holder) : null;
  return new Vec2(point ?? position);
}

/**
 * The point of what the end of an arrow is at, if its start is at something
 * else. An arrow from a bond to one of its own atoms is that short.
 */
export function getNeighborSpot(
  struct: Struct,
  start: Vec2,
  end: Vec2,
): Vec2 | null {
  const points = getHoldPoints(struct);
  const [from, to] = [start, end].map((at) => getNearest(points, at));
  const isSame = from?.map === to?.map && from?.id === to?.id;
  return to && !isSame ? getHoldPoint(struct, to) : null;
}

function getHoldingAtoms(struct: Struct, holder: ArrowHolder | null): number[] {
  if (!holder) {
    return [];
  }
  const bond = holder.map === 'bonds' ? struct.bonds.get(holder.id) : null;
  return bond ? [bond.begin, bond.end] : [holder.id];
}

export function getHeldArrowIds(struct: Struct): Set<number> {
  if (!hasCurvedArrows(struct)) {
    return new Set();
  }
  const points = getHoldPoints(struct);
  return new Set(
    [...struct.rxnArrows.entries()]
      .filter(
        ([, arrow]) =>
          isCurved(arrow) && arrow.pos.some((end) => getNearest(points, end)),
      )
      .map(([id]) => id),
  );
}

/**
 * Remembers what holds the arrows, for when several molecules are moved one
 * after the other and pass each other. Gives where the arrows belong then.
 */
export function followHeldArrows(struct: Struct): () => Map<number, ArrowForm> {
  if (!hasCurvedArrows(struct)) {
    return () => new Map();
  }
  const points = getHoldPoints(struct);
  const arrows = [...getHeldArrowIds(struct)].flatMap((id) => {
    const arrow = struct.rxnArrows.get(id);
    return arrow ? [{ id, arrow }] : [];
  });
  const held = arrows.map(({ id, arrow }) => ({
    id,
    height: arrow.height,
    ends: arrow.pos.map((end) => {
      const holder = getNearest(points, end);
      const point = holder && getHoldPoint(struct, holder);
      return {
        position: new Vec2(end),
        holder,
        from: point && new Vec2(point),
      };
    }),
  }));
  return () =>
    new Map(
      held.map(({ id, height, ends }) => {
        const pos = ends.map(({ position, holder, from }) => {
          const to = holder && getHoldPoint(struct, holder);
          return from && to ? position.add(to.sub(from)) : position;
        });
        return [id, { pos, height }];
      }),
    );
}

/**
 * What becomes of curved arrows when these atoms are moved, or mirrored. Of an
 * arrow that is moved with them, the end at something else stays there. Arrows
 * that stay, or only move along, are left out.
 */
export function getArrowsAfterMove(
  struct: Struct,
  movedAtoms: ReadonlySet<number>,
  movedArrows: ReadonlySet<number>,
  move: Move,
  isMirrored = false,
): Map<number, ArrowForm> {
  const result = new Map<number, ArrowForm>();
  if (!hasCurvedArrows(struct)) {
    return result;
  }
  const points = getHoldPoints(struct);
  struct.rxnArrows.forEach((arrow, id) => {
    if (!isCurved(arrow)) return;

    const isTaken = movedArrows.has(id);
    const ends = arrow.pos.map((position) => {
      const atoms = getHoldingAtoms(struct, getNearest(points, position));
      const moved = atoms.filter((atomId) => movedAtoms.has(atomId));
      return { position, atoms, moved };
    });
    const movedEnds = ends.filter(({ moved }) => moved.length > 0).length;
    const isTurnedOver =
      isMirrored && (isTaken || movedEnds === arrow.pos.length);
    const isApart = ends.some(({ atoms, moved }) =>
      isTaken ? movedEnds > 0 && atoms.length > moved.length : moved.length > 0,
    );
    if (!isTurnedOver && !isApart) return;

    const pos = ends.map(({ position, atoms, moved }) => {
      if (moved.length > 0 && moved.length < atoms.length) {
        // One atom of a bond moves its middle half as far.
        return moved
          .map((atomId) => getVisiblePosition(struct, atomId))
          .reduce(
            (sum, atom) => sum.addScaled(Vec2.diff(move(atom), atom), 0.5),
            position,
          );
      }
      const isFollowing =
        moved.length > 0 ||
        (isTaken && (atoms.length === 0 || movedEnds === 0));
      return isFollowing ? move(position) : new Vec2(position);
    });
    const height = arrow.height ?? 0;
    result.set(id, { pos, height: isTurnedOver ? -height : height });
  });
  return result;
}

/**
 * Indigo takes any arrow for that of a reaction, and makes curved ones straight,
 * so it gets a drawing without those that are held.
 */
export function removeHeldArrows(struct: Struct): void {
  getHeldArrowIds(struct).forEach((id) => struct.rxnArrows.delete(id));
}

interface Molecule {
  atomIds: number[];
  /** The same for the same molecule. */
  key: string;
}

function getMolecules(struct: Struct, withHydrogens: boolean): Molecule[] {
  const neighbors = new Map<number, number[]>();
  struct.atoms.forEach(({ label, isotope }, id) => {
    if (withHydrogens || label !== 'H' || isotope) neighbors.set(id, []);
  });
  struct.bonds.forEach(({ begin, end }) => {
    if (neighbors.has(begin) && neighbors.has(end)) {
      neighbors.get(begin)?.push(end);
      neighbors.get(end)?.push(begin);
    }
  });

  const seen = new Set<number>();
  const molecules: Molecule[] = [];
  neighbors.forEach((_, firstId) => {
    if (seen.has(firstId)) return;
    seen.add(firstId);
    const atomIds = [firstId];
    // The list grows while it is gone through.
    for (const id of atomIds) {
      neighbors.get(id)?.forEach((next) => {
        if (!seen.has(next)) {
          seen.add(next);
          atomIds.push(next);
        }
      });
    }
    atomIds.sort((a, b) => a - b);
    const places = new Map(atomIds.map((id, index) => [id, index]));
    const key = atomIds.map((id) => [
      struct.atoms.get(id)?.label,
      (neighbors.get(id) ?? [])
        .map((next) => places.get(next) ?? -1)
        .sort((a, b) => a - b),
    ]);
    molecules.push({ atomIds, key: JSON.stringify(key) });
  });
  return molecules;
}

/**
 * Which atom is which in a drawing that Indigo sent back. Molecules can come in
 * another order, but the atoms of one do not. Hydrogens may come and go, so
 * those that have kept theirs are looked for first.
 */
function getSameAtoms(before: Struct, after: Struct): Map<number, number> {
  const result = new Map<number, number>();
  const taken = new Set<number>();
  [true, false].forEach((withHydrogens) => {
    const left = getMolecules(after, withHydrogens).filter(
      ({ atomIds }) => !atomIds.some((id) => taken.has(id)),
    );
    getMolecules(before, withHydrogens).forEach(({ atomIds, key }) => {
      if (atomIds.some((id) => result.has(id))) return;
      const index = left.findIndex((molecule) => molecule.key === key);
      if (index < 0) return;
      const [same] = left.splice(index, 1);
      atomIds.forEach((id, place) => {
        result.set(id, same.atomIds[place]);
        taken.add(same.atomIds[place]);
      });
    });
  });
  return result;
}

/**
 * Adds the held arrows of the same drawing before Indigo changed it, on what
 * they held there. An end that was free keeps its place beside the other end.
 */
export function putHeldArrowsBack(before: Struct, after: Struct): void {
  const newIds = getSameAtoms(before, after);
  const getNewHolder = ({ map, id }: ArrowHolder): ArrowHolder | null => {
    if (map === 'atoms') {
      const newId = newIds.get(id);
      return newId === undefined ? null : { map, id: newId };
    }
    const bond = before.bonds.get(id);
    const ends = [bond?.begin, bond?.end].map((end) => newIds.get(end ?? -1));
    const newId = after.bonds.find((_, { begin, end }) =>
      ends.every((atomId) => atomId === begin || atomId === end),
    );
    return newId === null ? null : { map, id: newId };
  };
  const points = getHoldPoints(before);
  const getNewEnd = (position: Vec2): Vec2 | null => {
    const holder = getNearest(points, position);
    const newHolder = holder && getNewHolder(holder);
    const from = holder && getHoldPoint(before, holder);
    const to = newHolder && getHoldPoint(after, newHolder);
    return from && to ? to.add(Vec2.diff(position, from)) : null;
  };

  getHeldArrowIds(before).forEach((id) => {
    const arrow = before.rxnArrows.get(id)?.clone();
    if (!arrow) return;
    const across = Vec2.diff(arrow.pos[1], arrow.pos[0]);
    const [start, end] = arrow.pos.map(getNewEnd);
    if (start || end) {
      arrow.pos = [
        start ?? Vec2.diff(end as Vec2, across),
        end ?? (start as Vec2).add(across),
      ];
    }
    after.rxnArrows.add(arrow);
  });
}
