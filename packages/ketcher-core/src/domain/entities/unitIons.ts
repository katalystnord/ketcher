import { Elements } from 'domain/constants';
import { getMolecules } from './polymerChain';
import { SGroup } from './sgroup';
import type { Struct } from './struct';
import { Vec2 } from './vec2';

/**
 * Ions beside a polymer. A sodium next to the oxygen of a repeating unit is a
 * part of that unit, although no bond says so.
 */

// How far an ion may be from the charge it goes with, in bond lengths
const ION_REACH = 1.5;

const getCharge = (struct: Struct, atomId: number) =>
  struct.atoms.get(atomId)?.charge ?? 0;

const getTotalCharge = (struct: Struct, atoms: number[]) =>
  atoms.reduce((sum, atomId) => sum + getCharge(struct, atomId), 0);

const isUnit = ({ type }: SGroup) => type === SGroup.TYPES.SRU;

const getGroups = (struct: Struct) =>
  [...struct.sgroups.values()].filter((sgroup) => !SGroup.isDataSGroup(sgroup));

/** The atom of the nearest opposite charge in another molecule. */
function findOppositeCharge(struct: Struct, ion: number[]): number | null {
  const sign = Math.sign(getTotalCharge(struct, ion));
  if (sign === 0) {
    return null;
  }
  const charged = ion.filter(
    (atomId) => Math.sign(getCharge(struct, atomId)) === sign,
  );
  const own = new Set(ion);
  let nearest: number | null = null;
  let minDistance = ION_REACH;
  struct.atoms.forEach((atom, atomId) => {
    if (Math.sign(atom.charge ?? 0) !== -sign || own.has(atomId)) return;
    charged.forEach((chargedId) => {
      const position = struct.atoms.get(chargedId)?.pp;
      const distance = position ? Vec2.dist(position, atom.pp) : Infinity;
      if (distance <= minDistance) {
        minDistance = distance;
        nearest = atomId;
      }
    });
  });
  return nearest;
}

/**
 * The groups that get ions, and all their atoms then: a unit with an opposite
 * charge next to an ion, and what is around that unit.
 */
export function getGroupsWithNewIons(struct: Struct): Map<number, number[]> {
  const result = new Map<number, number[]>();
  const groups = getGroups(struct);
  if (!groups.some(isUnit)) {
    return result;
  }

  getMolecules(struct).forEach((ion) => {
    if (getTotalCharge(struct, ion) === 0) return;
    const own = new Set(ion);
    // One that is a part of a group already is where it was put.
    const isFree = groups.every((group) => {
      const inside = group.atoms.filter((atomId) => own.has(atomId)).length;
      return inside === 0 || (inside === group.atoms.length && !isUnit(group));
    });
    const target = isFree ? findOppositeCharge(struct, ion) : null;
    if (target === null) return;
    const [unit] = groups
      .filter((group) => isUnit(group) && group.atoms.includes(target))
      .sort((a, b) => a.atoms.length - b.atoms.length);
    if (!unit) return;
    groups
      .filter(({ atoms }) =>
        unit.atoms.every((atomId) => atoms.includes(atomId)),
      )
      .forEach(({ id, atoms }) => {
        result.set(id, [...(result.get(id) ?? atoms), ...ion]);
      });
  });
  return result;
}

/**
 * What of a unit has no bond to its chain, and stays in it when a bracket goes
 * to another bond: not the ions of a charge that is then outside.
 */
export function getKeptIons(
  struct: Struct,
  previousAtoms: number[],
  atoms: number[],
): number[] {
  const previous = new Set(previousAtoms);
  const unit = new Set(atoms);
  return getMolecules(struct)
    .filter((molecule) =>
      molecule.every((atomId) => previous.has(atomId) && !unit.has(atomId)),
    )
    .filter((ion) => {
      const target = findOppositeCharge(struct, ion);
      return target === null || unit.has(target);
    })
    .flat();
}

/** The atoms of a group that have a bond, or more, to any of these. */
export function getAtomsBondedTo(
  struct: Struct,
  sgroup: SGroup,
  atoms: number[],
): number[] {
  const bonded = new Set(
    getMolecules(struct)
      .filter((molecule) => atoms.some((atomId) => molecule.includes(atomId)))
      .flat(),
  );
  return sgroup.atoms.filter((atomId) => bonded.has(atomId));
}

/** The formula of an ion with its charge: Na+, Ca 2+. */
function getIonName(struct: Struct, ion: number[]): string {
  const counts = new Map<string, number>();
  const add = (label: string, count: number) => {
    if (count > 0) counts.set(label, (counts.get(label) ?? 0) + count);
  };
  ion.forEach((atomId) => {
    const atom = struct.atoms.get(atomId);
    if (!atom) return;
    if (Elements.get(atom.label)) add(atom.label, 1);
    add('H', atom.implicitH);
  });
  const hasCarbon = counts.has('C');
  const getRank = (label: string) => {
    if (label === 'C') return 0;
    return label === 'H' && hasCarbon ? 1 : 2;
  };
  const formula = [...counts]
    .sort(([a], [b]) => getRank(a) - getRank(b) || (a < b ? -1 : Number(a > b)))
    .map(([label, count]) => (count === 1 ? label : `${label}${count}`))
    .join('');
  const charge = getTotalCharge(struct, ion);
  const sign = charge > 0 ? '+' : '-';
  // A number would be taken for one of atoms without a gap.
  return Math.abs(charge) === 1
    ? formula + sign
    : `${formula} ${Math.abs(charge)}${sign}`;
}

/** The ions that are not in a polymer chain, nor in its weight, each once. */
export function getIonsLeftOut(
  struct: Struct,
  selectedAtomIds: Iterable<number> = struct.atoms.keys(),
): string[] {
  const units = [...struct.sgroups.values()].filter(isUnit);
  const selected = new Set(selectedAtomIds);
  const names = getMolecules(struct, isUnit)
    .filter(
      (molecule) =>
        molecule.some((atomId) => selected.has(atomId)) &&
        !units.some(({ atoms }) => molecule.includes(atoms[0])) &&
        getTotalCharge(struct, molecule) !== 0,
    )
    .map((ion) => getIonName(struct, ion));
  return [...new Set(names)];
}
