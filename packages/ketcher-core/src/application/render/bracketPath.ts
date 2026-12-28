import {
  type BracketShape,
  type UnitBracket,
  getBracketEnds,
} from 'domain/entities/repeatingUnit';
import { Vec2 } from 'domain/entities/vec2';
import { toFixed } from 'utilities';

// How far the ends of a bracket reach in, in bond lengths
const ARM_LENGTH = 0.18;

/** An SVG path for a bracket on a bond. */
export function getBracketPath(
  bracket: UnitBracket,
  shape: BracketShape,
  toCanvas: (position: Vec2) => Vec2,
): string {
  const [a, b] = getBracketEnds(bracket);
  // A position by how far it is from the first end to the second, and out
  const at = (along: number, out: number) => {
    const { x, y } = toCanvas(
      Vec2.lc2(a, 1 - along, b, along).addScaled(bracket.out, out * ARM_LENGTH),
    );
    return `${toFixed(x)},${toFixed(y)}`;
  };

  switch (shape) {
    case 'parenthetic':
      // The curve goes through the middle of the bond, its ends lean inward.
      return `M${at(0, -1)}C${at(0.28, 1 / 3)} ${at(0.72, 1 / 3)} ${at(1, -1)}`;
    case 'curly':
      return (
        `M${at(0, -1)}C${at(0, -0.2)} ${at(0.06, 0)} ${at(0.15, 0)}` +
        `L${at(0.35, 0)}C${at(0.44, 0)} ${at(0.49, 0.2)} ${at(0.5, 1)}` +
        `C${at(0.51, 0.2)} ${at(0.56, 0)} ${at(0.65, 0)}` +
        `L${at(0.85, 0)}C${at(0.94, 0)} ${at(1, -0.2)} ${at(1, -1)}`
      );
    case 'square':
    default:
      return `M${at(0, -1)}L${at(0, 0)}L${at(1, 0)}L${at(1, -1)}`;
  }
}
