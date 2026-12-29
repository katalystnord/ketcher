import { Elements } from 'domain/constants/elements';
import { Bond } from 'domain/entities/bond';
import { RxnArrowMode } from 'domain/entities/rxnArrow';
import { SimpleObjectMode } from 'domain/entities/simpleObject';
import { Vec2 } from 'domain/entities/vec2';
import { HAPTIC_BOND_ALLOWED_METALS } from 'domain/helpers/hapticBond';
import { KetSerializer } from '../ket';
import { Sk2Drawing } from './sk2Drawing';
import {
  DUMMY_POINT,
  forEachObject,
  LABEL,
  readBracket,
  readMolecule,
  readPages,
  readPath,
  readText,
  type Sk2Atom,
  type Sk2Bracket,
  type Sk2Heads,
  type Sk2Molecule,
  type Sk2Object,
  type Sk2Page,
  type Sk2Path,
  type Sk2Text,
} from './sk2File';

/** What is in a file but cannot be shown */
export type Sk2LeftOut = 'object' | 'damaged' | 'unknown';

export interface Sk2Result {
  ket: string;
  leftOut: Sk2LeftOut[];
}

/** The usual length of a bond. A page has 300 units to the inch. */
const BOND = 83;
const UNITS_PER_POINT = 300 / 72;
/** Sizes of text in KET files are for bonds of this length. */
const PIXELS_PER_BOND = 40;
/** Straight pieces for one of a curve */
const CURVE_STEPS = 8;
const MIN_LENGTH = 1e-3;

const { TYPE, STEREO } = Bond.PATTERN;
const BOND_TYPES = new Map([
  [2, { type: TYPE.DOUBLE, stereo: STEREO.NONE }],
  [3, { type: TYPE.TRIPLE, stereo: STEREO.NONE }],
  [4, { type: TYPE.SINGLE, stereo: STEREO.UP }],
  [5, { type: TYPE.SINGLE, stereo: STEREO.DOWN }],
  [6, { type: TYPE.DATIVE, stereo: STEREO.NONE }],
  [7, { type: TYPE.SINGLE, stereo: STEREO.EITHER }],
]);

const FONT_FLAGS = {
  bold: 0x0001,
  italic: 0x0004,
  superscript: 0x0100,
  subscript: 0x0200,
};

interface TextPart {
  text: string;
  /** In points */
  size: number;
  bold?: boolean;
  italic?: boolean;
  superscript?: boolean;
  subscript?: boolean;
}

interface DrawnText {
  position: Vec2;
  size: Vec2;
  paragraphs: TextPart[][];
}

/** What a label has become, and which of the atoms bonds go to */
interface AddedAtoms {
  members: number[];
  wayOut?: number;
}

interface DrawnGroup {
  atomIds: number[];
  /** Fields of the group in KET besides its atoms */
  fields: Record<string, unknown>;
  attachmentAtom?: number;
}

interface DrawnArrow {
  mode: RxnArrowMode;
  ends: [Vec2, Vec2];
  height?: number;
}

function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return a.add(Vec2.diff(b, a).scaled(t));
}

function getPathPoints({ nodes, isClosed }: Sk2Path): Vec2[] {
  if (nodes.length === 0) return [];
  const points = [nodes[0].at];
  const targets = isClosed ? [...nodes.slice(1), nodes[0]] : nodes.slice(1);
  targets.forEach((to, index) => {
    const from = nodes[index];
    if (!from.out && !to.into) {
      points.push(to.at);
      return;
    }
    const p = from.at.add(from.out ?? new Vec2());
    const q = to.at.add(to.into ?? new Vec2());
    for (let i = 1; i <= CURVE_STEPS; i++) {
      const t = i / CURVE_STEPS;
      const x = lerp(from.at, p, t);
      const y = lerp(p, q, t);
      const z = lerp(q, to.at, t);
      points.push(lerp(lerp(x, y, t), lerp(y, z, t), t));
    }
  });
  return points;
}

/** The box whose sides, or the middles of whose sides, have all the nodes */
function getPathBox({ nodes }: Sk2Path): [Vec2, Vec2] | null {
  if (nodes.length < 4) return null;
  const min = nodes.map(({ at }) => at).reduce(Vec2.min);
  const max = nodes.map(({ at }) => at).reduce(Vec2.max);
  const middle = Vec2.centre(min, max);
  const isNear = (a: number, b: number) => Math.abs(a - b) < 1;
  const isOnBox = ({ x, y }: Vec2) => {
    const isAtX = isNear(x, min.x) || isNear(x, max.x);
    const isAtY = isNear(y, min.y) || isNear(y, max.y);
    return (
      (isAtX && (isAtY || isNear(y, middle.y))) ||
      (isAtY && isNear(x, middle.x))
    );
  };
  return nodes.every(({ at }) => isOnBox(at)) ? [min, max] : null;
}

function getArrowMode(
  { codes, gap }: Sk2Heads,
  isBoth: boolean,
  isCurved: boolean,
  isDashed: boolean,
): RxnArrowMode {
  const isFilled = codes.some((code) => code & 0x10);
  const isHalf = codes.some((code) => [1, 3].includes(code & 0x0f));
  if (isCurved) {
    if (isFilled) return RxnArrowMode.EllipticalArcFilledTriangle;
    return isHalf
      ? RxnArrowMode.EllipticalArcOpenHalfAngle
      : RxnArrowMode.EllipticalArcOpenAngle;
  }
  if (codes.some((code) => (code & 0x0f) === 4)) {
    return RxnArrowMode.Retrosynthetic;
  }
  if (isBoth && gap > 0) {
    if (!isFilled) return RxnArrowMode.EquilibriumOpenAngle;
    return isHalf
      ? RxnArrowMode.EquilibriumFilledHalfBow
      : RxnArrowMode.EquilibriumFilledTriangle;
  }
  if (isBoth) return RxnArrowMode.BothEndsFilledTriangle;
  if (isDashed) return RxnArrowMode.DashedOpenAngle;
  return isFilled ? RxnArrowMode.FilledTriangle : RxnArrowMode.OpenAngle;
}

function getBracketShape(type: number): string {
  if (type === 7) return 'curly';
  return type === 8 ? 'square' : 'parenthetic';
}

/** A bracket stands on the side from its last corner to its first. */
function getBracketPoints({ type, corners, depth }: Sk2Bracket): Vec2[] {
  const [top, across, , bottom] = corners;
  const side = Vec2.diff(across, top);
  const lip = side.length() > 0 ? side.normalized().scaled(depth) : side;
  if (getBracketShape(type) === 'square') {
    return [top.add(lip), top, bottom, bottom.add(lip)];
  }
  const steps = 2 * CURVE_STEPS;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return lerp(top, bottom, t).add(lip.scaled((2 * t - 1) ** 2));
  });
}

class Sk2Converter {
  readonly leftOut = new Set<Sk2LeftOut>();
  private readonly drawing = new Sk2Drawing();
  private readonly groups: DrawnGroup[] = [];
  private readonly haptics: { atomIds: number[]; metals: number[] }[] = [];
  private readonly arrows: DrawnArrow[] = [];
  private readonly shapes: { mode: SimpleObjectMode; ends: Vec2[] }[] = [];
  private pluses: Vec2[] = [];
  private readonly texts: DrawnText[] = [];
  private readonly brackets: Sk2Bracket[] = [];
  private readonly tied = new Map<string, Set<number>>();
  private offset = new Vec2();

  addPage(page: Sk2Page): void {
    forEachObject(
      page.objects,
      page.objectCount,
      (object) => this.addObject(object, page),
      () => this.leftOut.add('damaged'),
    );
    // The next page goes below.
    this.offset = this.offset.add(new Vec2(0, page.height));
  }

  private addObject({ type, content }: Sk2Object, page: Sk2Page): void {
    switch (type) {
      case 1:
      case 2:
      case 3:
      case 5:
      case 6:
      case 7: {
        content.u8();
        const isDashed = page.styles[content.i16()]?.isDashed;
        content.i16();
        const heads = page.styles[content.i16()]?.heads;
        this.addLine(type, readPath(content), heads, isDashed);
        break;
      }
      case 9:
        content.take(8);
        this.addLine(3, readPath(content));
        break;
      case 8:
        this.addText(readText(content, page.styles));
        break;
      case 12: {
        const bracket = readBracket(content);
        const corners = bracket.corners.map((at) => at.add(this.offset));
        this.brackets.push({ ...bracket, corners });
        break;
      }
      case 253:
        this.addMolecule(readMolecule(content));
        break;
      case 255:
        this.leftOut.add('object');
        break;
      default:
        this.leftOut.add('unknown');
    }
  }

  // ---- lines, arrows and texts ----

  private addLine(
    type: number,
    path: Sk2Path,
    heads?: Sk2Heads,
    isDashed = false,
  ): void {
    const points = getPathPoints(path).map((at) => at.add(this.offset));
    if (heads?.codes.some((code) => code !== 0) && !path.isClosed) {
      const isCurved = path.nodes.some(({ into, out }) => into ?? out);
      this.addArrow(points, heads, isCurved, isDashed);
      return;
    }
    const box = type === 3 || type === 5 ? getPathBox(path) : null;
    if (box) {
      const mode =
        type === 3 ? SimpleObjectMode.rectangle : SimpleObjectMode.ellipse;
      this.shapes.push({ mode, ends: box.map((at) => at.add(this.offset)) });
      return;
    }
    this.addLines(points);
  }

  private addLines(points: Vec2[]): void {
    points.slice(1).forEach((to, index) => {
      const ends = [points[index], to];
      if (Vec2.dist(ends[0], to) > MIN_LENGTH) {
        this.shapes.push({ mode: SimpleObjectMode.line, ends });
      }
    });
  }

  private addArrow(
    points: Vec2[],
    heads: Sk2Heads,
    isCurved: boolean,
    isDashed: boolean,
  ): void {
    if (points.length < 2) return;
    const [end, otherEnd, start, otherStart] = heads.codes.map(
      (code) => code & 0x0f,
    );
    const isAtEnd = end !== 0 || otherEnd !== 0;
    const isBoth = isAtEnd && (start !== 0 || otherStart !== 0);
    const mode = getArrowMode(heads, isBoth, isCurved, isDashed);
    const line = isAtEnd ? points : [...points].reverse();
    const tip = line[line.length - 1];
    if (!isCurved) {
      // Of a line with corners the last piece is the arrow.
      const from = line[line.length - 2];
      this.addLines(line.slice(0, -1));
      if (Vec2.dist(from, tip) > MIN_LENGTH) {
        this.arrows.push({ mode, ends: [from, tip] });
      }
      return;
    }
    const from = line[0];
    if (Vec2.dist(from, tip) <= MIN_LENGTH) return;
    const along = Vec2.diff(tip, from).normalized();
    const up = new Vec2(along.y, -along.x);
    const height = line
      .map((at) => Vec2.dot(Vec2.diff(at, from), up))
      .reduce((most, one) => (Math.abs(one) >= Math.abs(most) ? one : most));
    this.arrows.push({ mode, ends: [from, tip], height });
  }

  private addText({ min, max, lines }: Sk2Text): void {
    const position = min.add(this.offset);
    const size = Vec2.diff(max, min);
    const paragraphs = lines.map((runs) =>
      runs
        .filter(({ text }) => text !== '')
        .map(({ text, font }) => ({
          text,
          size: font.size / 2,
          bold: (font.flags & FONT_FLAGS.bold) !== 0,
          italic: (font.flags & FONT_FLAGS.italic) !== 0,
          superscript: (font.flags & FONT_FLAGS.superscript) !== 0,
          subscript: (font.flags & FONT_FLAGS.subscript) !== 0,
        })),
    );
    const plain = paragraphs
      .map((parts) => parts.map(({ text }) => text).join(''))
      .join('\n')
      .trim();
    if (plain === '+') {
      this.pluses.push(position.add(size.scaled(0.5)));
    } else if (plain !== '') {
      this.texts.push({ position, size, paragraphs });
    }
  }

  // ---- molecules ----

  /**
   * Gives which atom each has become. Of a label that stands for several it is
   * the one that has the bonds.
   */
  private addMolecule(molecule: Sk2Molecule): (number | undefined)[] {
    const isCenter = (index: number) =>
      molecule.atoms[index].element === DUMMY_POINT &&
      molecule.spread.some(
        ({ center, bondIds }) => center === index && bondIds.length > 0,
      );
    const ids = molecule.atoms.map((atom, index) => {
      if (isCenter(index)) return undefined;
      const { members, wayOut } = this.addAtom(atom);
      new Set(atom.ties).forEach((tie) => {
        const tied = this.tied.get(tie) ?? new Set();
        members.forEach((id) => tied.add(id));
        this.tied.set(tie, tied);
      });
      return wayOut;
    });

    molecule.bonds.forEach((bond) => {
      const [begin, end] = bond.ends.map((index) => ids[index]);
      if (begin === undefined || end === undefined || begin === end) return;
      if (this.drawing.getBondId(begin, end) !== undefined) return;
      const kind = BOND_TYPES.get(bond.type) ?? {
        type: TYPE.SINGLE,
        stereo: STEREO.NONE,
      };
      this.drawing.addBond({ begin, end, ...kind });
    });

    molecule.spread.forEach(({ bondIds, center }) => {
      const spreadIds = bondIds.map((index) => {
        const [begin, end] =
          molecule.bonds[index]?.ends.map((atomIndex) => ids[atomIndex]) ?? [];
        return begin === undefined || end === undefined
          ? undefined
          : this.drawing.getBondId(begin, end);
      });
      const atomIds = this.spreadElectrons(
        [...new Set(spreadIds)]
          .filter((id): id is number => id !== undefined)
          .sort((a, b) => a - b),
      );
      const last = this.drawing.atoms[atomIds[atomIds.length - 1]];
      // A charge in the middle of a ring is that of the ring.
      if (last && molecule.atoms[center]?.element === DUMMY_POINT) {
        last.charge += molecule.atoms[center].charge;
      }
      const others = molecule.bonds
        .filter(({ ends }) => ends.includes(center))
        .flatMap(({ ends }) => ends)
        .filter((index) => index !== center)
        .map((index) => ids[index])
        .filter((id): id is number => id !== undefined);
      if (others.length > 0 && atomIds.length > 1) {
        this.addHaptic(atomIds, others);
      }
    });
    return ids;
  }

  private addHaptic(atomIds: number[], others: number[]): void {
    this.haptics.push({ atomIds, metals: [...new Set(others)] });
  }

  /**
   * Makes double bonds of these, which are single ones with a curve beside them,
   * or aromatic ones when they are a ring. Returns their atoms.
   */
  private spreadElectrons(bondIds: number[]): number[] {
    const degrees = new Map<number, number>();
    const bonds = bondIds.map((id) => this.drawing.bonds[id]);
    bonds.forEach(({ begin, end }) =>
      [begin, end].forEach((id) => degrees.set(id, (degrees.get(id) ?? 0) + 1)),
    );
    const isRing =
      bonds.length > 2 && [...degrees.values()].every((degree) => degree === 2);
    const withDouble = new Set<number>();
    // From an end on, for as many double bonds as there can be
    const left = [...bonds];
    while (left.length > 0) {
      const next = left.findIndex(({ begin, end }) =>
        [begin, end].some((id) => degrees.get(id) === 1 || withDouble.has(id)),
      );
      const [bond] = left.splice(Math.max(next, 0), 1);
      const isPlain =
        bond.stereo === STEREO.NONE &&
        (bond.type === TYPE.SINGLE || bond.type === TYPE.DOUBLE);
      if (!isPlain) continue;
      if (isRing) {
        bond.type = TYPE.AROMATIC;
      } else if (!withDouble.has(bond.begin) && !withDouble.has(bond.end)) {
        bond.type = TYPE.DOUBLE;
        withDouble.add(bond.begin).add(bond.end);
      }
    }
    return [...degrees.keys()].sort((a, b) => a - b);
  }

  /** Adds an atom, or all of those that its label stands for. */
  private addAtom(raw: Sk2Atom): AddedAtoms {
    const position = raw.position.add(this.offset);
    if (raw.fragment && raw.fragment.atoms.length > 0) {
      return this.addFoldedGroup(raw.fragment, raw.label, position);
    }
    let label: string | undefined = '*';
    let { isotope } = raw;
    let rgroup: number | undefined;
    if (raw.element === LABEL && raw.label) {
      const number = Number(/^R(\d{1,2})$/.exec(raw.label)?.[1]);
      if (number >= 1 && number <= 32) rgroup = number;
      label = raw.label === 'D' ? 'H' : raw.label;
      isotope ??= raw.label === 'D' ? 2 : undefined;
    } else if (raw.element >= 0) {
      label = Elements.get(raw.element + 1)?.label;
    } else if (raw.element < DUMMY_POINT) {
      label = undefined;
    }
    if (label === undefined) {
      this.leftOut.add('unknown');
      return { members: [] };
    }
    // ChemSketch makes up charges for metals with many bonds.
    const isMadeUp = !raw.isChargeSet && HAPTIC_BOND_ALLOWED_METALS.has(label);
    const charge = isMadeUp ? 0 : raw.charge;
    const id = this.drawing.addAtom({
      label,
      position,
      charge,
      isotope,
      rgroup,
    });
    return { members: [id], wayOut: id };
  }

  /** A label with a structure behind it is a group that is folded up. */
  private addFoldedGroup(
    fragment: Sk2Molecule,
    name: string,
    position: Vec2,
  ): AddedAtoms {
    const inside = new Sk2Converter();
    const insideIds = inside.addMolecule(fragment);
    inside.leftOut.forEach((what) => this.leftOut.add(what));
    const { atoms, bonds } = inside.drawing;
    if (atoms.length === 0) return { members: [] };
    // Nothing says where the atoms are.
    const start = insideIds[fragment.wayOut] ?? 0;
    inside.drawing.layOutFrom(start, BOND);
    const middle = atoms
      .reduce((sum, atom) => sum.add(atom.position), new Vec2())
      .scaled(1 / atoms.length);
    const shift = Vec2.diff(position, middle);
    const atomIds = atoms.map((atom) =>
      this.drawing.addAtom({ ...atom, position: atom.position.add(shift) }),
    );
    bonds.forEach((bond) =>
      this.drawing.addBond({
        ...bond,
        begin: atomIds[bond.begin],
        end: atomIds[bond.end],
      }),
    );
    this.groups.push({
      atomIds,
      fields: { type: 'SUP', name },
      attachmentAtom: atomIds[start],
    });
    return { members: atomIds, wayOut: atomIds[start] };
  }

  // ---- brackets ----

  private addBrackets(): void {
    const pairs = new Map<string, Sk2Bracket[]>();
    this.brackets.forEach((bracket) => {
      const pair = pairs.get(bracket.tie) ?? [];
      pair.push(bracket);
      pairs.set(bracket.tie, pair);
    });
    [...pairs.keys()].sort().forEach((tie) => {
      const pair = pairs.get(tie) ?? [];
      const subscript = pair.find(({ label }) => label)?.label ?? '';
      const atomIds = [...(this.tied.get(tie) ?? [])];
      if (atomIds.length > 0 && /^[\p{L}\p{N}][^+-]*$/u.test(subscript)) {
        const side = { type: getBracketShape(pair[0].type) };
        const brackets = { opening: side, closing: side };
        const fields = {
          type: 'SRU',
          subscript,
          connectivity: 'HT',
          brackets,
        };
        this.groups.push({ atomIds, fields });
        return;
      }
      pair.forEach((bracket) => {
        this.addLines(getBracketPoints(bracket));
        if (bracket.label) {
          // Beside the first corner of the bracket
          this.texts.push({
            position: bracket.corners[0].add(new Vec2(10, -25)),
            size: new Vec2(30 * [...bracket.label].length, 50),
            paragraphs: [[{ text: bracket.label, size: 12 }]],
          });
        }
      });
    });
  }

  /** A plus that touches an atom is a charge that somebody wrote. */
  private turnChargesIntoTexts(): void {
    const size = new Vec2(30, 45);
    this.pluses = this.pluses.filter((plus) => {
      const isCharge = this.drawing.atoms.some(
        ({ position }) => Vec2.dist(position, plus) < 0.6 * BOND,
      );
      if (isCharge) {
        const position = Vec2.diff(plus, size.scaled(0.5));
        const paragraphs = [[{ text: '+', size: 10 }]];
        this.texts.push({ position, size, paragraphs });
      }
      return !isCharge;
    });
  }

  // ---- KET ----

  private getScale(): number {
    const lengths = this.drawing.bonds
      .map(({ begin, end }) =>
        Vec2.dist(
          this.drawing.atoms[begin].position,
          this.drawing.atoms[end].position,
        ),
      )
      .sort((a, b) => a - b);
    const middle = Math.floor(lengths.length / 2);
    const median =
      lengths.length % 2 === 1
        ? lengths[middle]
        : (lengths[middle - 1] + lengths[middle]) / 2;
    return 1 / (median > 1 ? median : BOND);
  }

  getKet(): string {
    this.addBrackets();
    this.turnChargesIntoTexts();
    const scale = this.getScale();
    const toPoint = ({ x, y }: Vec2) => ({ x: x * scale, y: -y * scale, z: 0 });
    const toLocation = (at: Vec2) => Object.values(toPoint(at));

    const { atoms, bonds } = this.drawing;
    const molecules = this.drawing.getMolecules([
      ...this.groups.map(({ atomIds }) => atomIds),
      ...this.haptics.map(({ atomIds }) => atomIds),
    ]);
    // The molecule of each atom, and its number there
    const places = new Map<number, { molecule: number; index: number }>();
    molecules.forEach((atomIds, molecule) =>
      atomIds.forEach((id, index) => places.set(id, { molecule, index })),
    );
    const getIndex = (id: number) => places.get(id)?.index;
    const nodes: Record<string, unknown>[] = molecules.map((atomIds) => ({
      type: 'molecule',
      atoms: atomIds.map((id) => {
        const { label, position, charge, isotope, rgroup } = atoms[id];
        const location = toLocation(position);
        return rgroup
          ? { type: 'rg-label', location, $refs: [`rg-${rgroup}`] }
          : {
              label,
              location,
              ...(charge && { charge }),
              ...(isotope && { isotope }),
            };
      }),
      bonds: [],
      sgroups: [],
      attachmentGroups: [],
    }));
    const add = (atomId: number, list: string, value: unknown) => {
      const molecule = places.get(atomId)?.molecule ?? 0;
      return (nodes[molecule][list] as unknown[]).push(value) - 1;
    };

    bonds.forEach(({ begin, end, type, stereo }) =>
      add(begin, 'bonds', {
        type,
        atoms: [getIndex(begin), getIndex(end)],
        ...(stereo && { stereo }),
      }),
    );
    this.groups.forEach(({ atomIds, fields, attachmentAtom }) =>
      add(atomIds[0], 'sgroups', {
        ...fields,
        atoms: atomIds.map(getIndex),
        ...(attachmentAtom !== undefined && {
          attachmentPoints: [{ attachmentAtom: getIndex(attachmentAtom) }],
        }),
      }),
    );
    const connections = this.haptics.flatMap(({ atomIds, metals }) => {
      const group = {
        id: '',
        atoms: atomIds.map(getIndex),
      };
      group.id = String(add(atomIds[0], 'attachmentGroups', group));
      return metals.map((atomId) => ({
        type: 'haptic',
        endpoint1: {
          moleculeId: `mol${places.get(atomId)?.molecule}`,
          atomId: String(getIndex(atomId)),
        },
        endpoint2: {
          moleculeId: `mol${places.get(atomIds[0])?.molecule}`,
          attachmentGroupId: group.id,
        },
      }));
    });
    nodes.forEach((node) =>
      ['bonds', 'sgroups', 'attachmentGroups'].forEach((list) => {
        if ((node[list] as unknown[]).length === 0) delete node[list];
      }),
    );

    const getFontSize = (points: number) =>
      Math.max(
        Math.round(points * UNITS_PER_POINT * scale * PIXELS_PER_BOND),
        1,
      );
    const others = [
      ...this.arrows.map(({ mode, ends, height }) => ({
        type: 'arrow',
        data: {
          mode,
          pos: ends.map(toPoint),
          ...(height !== undefined && { height: height * scale }),
        },
      })),
      ...this.pluses.map((at) => ({
        type: 'plus',
        location: toLocation(at),
        prop: {},
      })),
      ...this.shapes.map(({ mode, ends }) => ({
        type: 'simpleObject',
        data: { mode, pos: ends.map(toPoint) },
      })),
      ...this.texts.map(({ position, size, paragraphs }) => ({
        type: 'text',
        boundingBox: {
          ...toPoint(position),
          width: size.x * scale,
          height: size.y * scale,
        },
        paragraphs: paragraphs.map((parts) => ({
          parts: parts.map(({ text, size: points, ...flags }) => ({
            text,
            ...Object.fromEntries(
              Object.entries(flags).filter(([, isSet]) => isSet),
            ),
            ...(points > 0 && { font: { size: getFontSize(points) } }),
          })),
        })),
      })),
    ];
    return JSON.stringify({
      ket_version: '2.0.0',
      root: {
        nodes: [...nodes.map((_, i) => ({ $ref: `mol${i}` })), ...others],
        ...(connections.length > 0 && { connections }),
      },
      ...Object.fromEntries(nodes.map((node, i) => [`mol${i}`, node])),
    });
  }
}

/** Reads a ChemSketch file. Throws an `Sk2Error` when that is not possible. */
export function convertSk2ToKet(file: Uint8Array): Sk2Result {
  const converter = new Sk2Converter();
  readPages(file).forEach((page) => converter.addPage(page));
  const serializer = new KetSerializer();
  const struct = serializer.deserialize(converter.getKet());
  // ChemSketch files have the wedges, but not which atoms are stereocenters.
  struct.setStereoLabelsToAtoms();
  return {
    ket: serializer.serialize(struct),
    leftOut: [...converter.leftOut],
  };
}
