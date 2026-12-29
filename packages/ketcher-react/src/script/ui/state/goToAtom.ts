import { type Struct, Vec2 } from 'ketcher-core';

// The least an atom has to lie in the direction of an arrow key: 0 is at a
// right angle to it.
const MIN_ALIGNMENT = 0.3;

/**
 * The atom that an arrow key goes to from the atom or bond under the cursor.
 * Of two that lie as much in that direction, it is the upper or left one.
 */
export function getNextAtomId(
  struct: Struct,
  hoveredItem: Record<string, number>,
  direction: Vec2,
): number | null {
  const { atoms: atomId, bonds: bondId } = hoveredItem;
  const bond = struct.bonds.get(bondId);
  const from = bond?.getCenter(struct) ?? struct.atoms.get(atomId)?.pp;
  if (!from) {
    return null;
  }

  const nearIds = bond
    ? [bond.begin, bond.end]
    : [...struct.bonds.values()].flatMap(({ begin, end }) => {
        if (begin === atomId) return [end];
        return end === atomId ? [begin] : [];
      });

  const candidates = nearIds.flatMap((id) => {
    const atom = struct.atoms.get(id);
    const isHidden = [...(atom?.sgs ?? [])].some((sgroupId) =>
      struct.sgroups.get(sgroupId)?.isContracted(),
    );
    if (!atom || isHidden) return [];
    const alignment = Vec2.dot(
      Vec2.diff(atom.pp, from).normalized(),
      direction,
    );
    return alignment > MIN_ALIGNMENT
      ? [{ id, alignment, order: atom.pp.x + atom.pp.y }]
      : [];
  });
  candidates.sort((a, b) =>
    Math.abs(a.alignment - b.alignment) < 1e-3
      ? a.order - b.order
      : b.alignment - a.alignment,
  );
  return candidates[0]?.id ?? null;
}
