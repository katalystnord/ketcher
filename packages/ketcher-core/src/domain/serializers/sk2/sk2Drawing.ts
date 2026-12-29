import { Vec2 } from 'domain/entities/vec2';

/** Looking for rings takes long in bigger molecules. */
const MAX_ATOMS_WITH_RINGS = 300;

export interface DrawnAtom {
  label: string;
  position: Vec2;
  charge: number;
  isotope?: number;
  rgroup?: number;
}

export interface DrawnBond {
  begin: number;
  end: number;
  type: number;
  stereo: number;
}

/** Atoms and bonds, before they become molecules of a KET file */
export class Sk2Drawing {
  readonly atoms: DrawnAtom[] = [];
  readonly bonds: DrawnBond[] = [];
  private readonly bondIds: number[][] = [];

  addAtom(atom: DrawnAtom): number {
    this.bondIds.push([]);
    return this.atoms.push(atom) - 1;
  }

  addBond(bond: DrawnBond): void {
    const id = this.bonds.push(bond) - 1;
    this.bondIds[bond.begin].push(id);
    this.bondIds[bond.end].push(id);
  }

  getBondId(a: number, b: number): number | undefined {
    return this.bondIds[a].find((id) => {
      const { begin, end } = this.bonds[id];
      return begin === b || end === b;
    });
  }

  getNeighbors(atomId: number): number[] {
    return this.bondIds[atomId].map((id) => {
      const { begin, end } = this.bonds[id];
      return begin === atomId ? end : begin;
    });
  }

  /** The atoms of each molecule, where groups can hold some together */
  getMolecules(groups: number[][]): number[][] {
    const parents = this.atoms.map((_, id) => id);
    const find = (id: number): number => {
      while (parents[id] !== id) {
        parents[id] = parents[parents[id]];
        id = parents[id];
      }
      return id;
    };
    const join = (a: number, b: number) => {
      const [x, y] = [find(a), find(b)];
      parents[Math.max(x, y)] = Math.min(x, y);
    };
    this.bonds.forEach(({ begin, end }) => join(begin, end));
    groups.forEach((atomIds) => atomIds.forEach((id) => join(atomIds[0], id)));

    const molecules = new Map<number, number[]>();
    parents.forEach((_, id) => {
      const first = find(id);
      const molecule = molecules.get(first);
      if (molecule) molecule.push(id);
      else molecules.set(first, [id]);
    });
    return [...molecules.values()];
  }

  /**
   * Gives the atoms places, with bonds of this length, from one on to the right.
   * This is for the few atoms behind a label.
   */
  layOutFrom(start: number, length: number): void {
    const done = new Set([start]);
    this.atoms[start].position = new Vec2();
    // An atom, the direction of the bond that led to it, and where to turn next
    const queue = [{ atomId: start, angle: 0, side: 1 }];
    const place = (
      atomId: number,
      center: Vec2,
      angle: number,
      far: number,
    ) => {
      const out = new Vec2(Math.cos(angle), Math.sin(angle)).scaled(far);
      this.atoms[atomId].position = center.add(out);
      done.add(atomId);
    };

    // The list grows while it is gone through.
    for (const { atomId, angle, side } of queue) {
      const { position } = this.atoms[atomId];
      const getNext = () =>
        this.getNeighbors(atomId).filter((id) => !done.has(id));

      let ring: number[] | null = null;
      if (this.atoms.length <= MAX_ATOMS_WITH_RINGS) {
        for (const id of getNext()) {
          ring ??= this.getRing(atomId, id);
        }
      }
      if (ring?.slice(1).every((id) => !done.has(id))) {
        const radius = length / 2 / Math.sin(Math.PI / ring.length);
        const out = new Vec2(Math.cos(angle), Math.sin(angle));
        const center = position.add(out.scaled(radius));
        ring.slice(1).forEach((id, index) => {
          const turned =
            angle + Math.PI * (1 + (2 * (index + 1)) / ring.length);
          place(id, center, turned, radius);
          queue.push({ atomId: id, angle: turned, side: 0 });
        });
      }

      const next = getNext();
      const step = (2 * Math.PI) / (next.length + 1);
      next.forEach((id, index) => {
        const turn =
          next.length === 1
            ? (side * Math.PI) / 3
            : step * (index + 1) - Math.PI;
        place(id, position, angle + turn, length);
        queue.push({
          atomId: id,
          angle: angle + turn,
          side: side === 0 ? 1 : -side,
        });
      });
    }
  }

  /** The smallest ring with this bond, from the first atom on */
  private getRing(first: number, second: number): number[] | null {
    const cameFrom = new Map([[second, first]]);
    const queue = [second];
    for (const atomId of queue) {
      for (const next of this.getNeighbors(atomId)) {
        const isWayBack = atomId === second && next === first;
        if (isWayBack || cameFrom.has(next)) continue;

        cameFrom.set(next, atomId);
        if (next === first) {
          const ring = [first];
          for (let id = atomId; id !== first; id = cameFrom.get(id) ?? first) {
            ring.push(id);
          }
          return ring;
        }
        queue.push(next);
      }
    }
    return null;
  }
}
