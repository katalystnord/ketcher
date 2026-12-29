import { Vec2 } from 'domain/entities/vec2';
import { decodeText, toUnicode } from './sk2Text';

/**
 * The records of ChemSketch files. There is no public description of the format;
 * this follows what was found in real files. Every record says how long it is, so
 * that whatever is not known can be passed over.
 */

const MARK = '\x0a\x00(C) ACD $$';
/** Without an isotope the number is far larger. */
const MAX_ISOTOPE = 999;
const MAX_COORDINATE = 1e7;
/** Groups in groups, and structures in labels, are not nested deeper. */
const MAX_DEPTH = 16;

export class Sk2Error extends Error {
  override name = 'Sk2Error';
}

export function isSk2(bytes: Uint8Array): boolean {
  return [...MARK].every((char, index) => bytes[index] === char.charCodeAt(0));
}

/** Little-endian values, one after the other */
export class Sk2Bytes {
  private position = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private skip(length: number): number {
    const start = this.position;
    if (length < 0 || start + length > this.bytes.length) {
      throw new Sk2Error('This ChemSketch file is damaged.');
    }
    this.position += length;
    return start;
  }

  take(length: number): Uint8Array {
    const start = this.skip(length);
    return this.bytes.subarray(start, start + length);
  }

  u8 = () => this.view.getUint8(this.skip(1));
  i8 = () => this.view.getInt8(this.skip(1));
  u16 = () => this.view.getUint16(this.skip(2), true);
  i16 = () => this.view.getInt16(this.skip(2), true);
  i32 = () => this.view.getInt32(this.skip(4), true);
  bool = () => this.u8() !== 0;

  f32(): number {
    const value = this.view.getFloat32(this.skip(4), true);
    if (!(Math.abs(value) < MAX_COORDINATE)) {
      throw new Sk2Error('This ChemSketch file is damaged.');
    }
    return value;
  }

  point(): Vec2 {
    const x = this.f32();
    return new Vec2(x, this.f32());
  }

  /** So many bytes as a 16-bit number says */
  short = () => new Sk2Bytes(this.take(this.u16()));
  /** So many bytes as a 32-bit number says */
  long = () => new Sk2Bytes(this.take(this.i32()));
  /** The same, but the number counts itself. */
  counted = () => new Sk2Bytes(this.take(this.i32() - 4));

  all = () => this.bytes;

  list<T>(count: number, read: () => T): T[] {
    const result: T[] = [];
    for (let i = 0; i < count; i++) {
      result.push(read());
    }
    return result;
  }

  /** A style or an object: what it is, and its content */
  record(): { type: number; content: Sk2Bytes } {
    const type = this.u8();
    const length = this.u8();
    const content =
      length === 0 ? this.long() : new Sk2Bytes(this.take(length));
    return { type, content };
  }
}

/** What it reads, or nothing if that is damaged */
export function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch (error) {
    if (error instanceof Sk2Error) return null;
    throw error;
  }
}

export interface Sk2Font {
  /** In half points */
  size: number;
  flags: number;
  isSymbol: boolean;
}

export interface Sk2Heads {
  /** At the end of both lines, and at their beginning */
  codes: number[];
  gap: number;
}

export interface Sk2Style {
  isDashed?: boolean;
  font?: Sk2Font;
  heads?: Sk2Heads;
}

export const PLAIN_FONT: Sk2Font = { size: 0, flags: 0, isSymbol: false };

export function readStyle(type: number, bytes: Sk2Bytes): Sk2Style {
  switch (type) {
    case 1:
      bytes.take(3);
      return { isDashed: bytes.u8() > 1 };
    case 3: {
      const version = bytes.u8();
      const size = bytes.i16();
      const flags = bytes.u16();
      bytes.take(4);
      const name = decodeText(bytes.take(bytes.u8()));
      bytes.i16();
      const charset = version > 0 ? bytes.i16() : 0;
      const isSymbol = name.toLowerCase() === 'symbol' || charset === 2;
      return { font: { size, flags, isSymbol } };
    }
    case 4:
      bytes.take(3);
      return { heads: { codes: [...bytes.take(4)], gap: bytes.i16() } };
    default:
      return {};
  }
}

/** A point of a line, with the handles of curves into and out of it */
interface Node {
  at: Vec2;
  into?: Vec2;
  out?: Vec2;
}

export interface Sk2Path {
  nodes: Node[];
  isClosed: boolean;
}

export function readPath(bytes: Sk2Bytes): Sk2Path {
  const count = bytes.i16();
  const isClosed = bytes.bool();
  const nodes = bytes.list(count, () => {
    const bits = bytes.u8();
    const at = bytes.point();
    const into = bits & 0x80 ? bytes.point() : undefined;
    const out = bits & 0x02 ? bytes.point() : undefined;
    return { at, into, out };
  });
  return { nodes, isClosed };
}

export const LABEL = -1;
export const DUMMY_POINT = -2;

export interface Sk2Atom {
  /** The number of the element less one, or one of the two above */
  element: number;
  charge: number;
  isChargeSet: boolean;
  isotope?: number;
  position: Vec2;
  label: string;
  fragment?: Sk2Molecule;
  /** What ties it to the brackets around it */
  ties: string[];
}

interface Sk2Bond {
  ends: [number, number];
  type: number;
}

/** Electrons that are spread over a number of bonds */
interface Sk2Spread {
  bondIds: number[];
  /** The point in their middle */
  center: number;
}

export interface Sk2Molecule {
  atoms: Sk2Atom[];
  bonds: Sk2Bond[];
  spread: Sk2Spread[];
  /** The atom that has the bond out of a label */
  wayOut: number;
}

export const readTie = (bytes: Sk2Bytes) =>
  Array.from(bytes.take(16), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );

export function readMolecule(bytes: Sk2Bytes, depth = 0): Sk2Molecule {
  if (depth > MAX_DEPTH) {
    throw new Sk2Error('This ChemSketch file is damaged.');
  }
  bytes.u8();
  const flags = bytes.u8();
  const atoms = bytes.list(bytes.i16(), () => readAtom(bytes.short(), depth));
  const bonds = bytes.list(bytes.i16(), () => readBond(bytes.short()));
  const wayOut = Math.max(bytes.i16(), 0);
  const molecule: Sk2Molecule = { atoms, bonds, wayOut, spread: [] };
  // The rest of what is in a label has to be passed over exactly.
  const stop = () => {
    if (depth > 0) throw new Sk2Error('This ChemSketch file is damaged.');
    return molecule;
  };
  if (bytes.i16() !== 0) return stop();
  if (flags & 0x01) bytes.take(5);
  if (flags & 0x04) {
    molecule.spread = bytes.list(bytes.i16(), () =>
      readSpread(bytes.counted()),
    );
  }
  if (flags & 0x08) return stop();
  if (flags & 0x80) bytes.counted();
  return molecule;
}

function readSpread(bytes: Sk2Bytes): Sk2Spread {
  bytes.take(3);
  bytes.counted();
  const bondIds = bytes.list(bytes.i16(), bytes.i16);
  return { bondIds, center: bytes.i16() };
}

function readBond(bytes: Sk2Bytes): Sk2Bond {
  bytes.take(7);
  return { ends: [bytes.i16(), bytes.i16()], type: bytes.u8() };
}

function readAtom(bytes: Sk2Bytes, depth: number): Sk2Atom {
  bytes.take(4);
  const flags = bytes.u8();
  bytes.i16();
  const element = bytes.i16();
  bytes.u8();
  const charge = bytes.i8();
  const isotope = bytes.i16();
  bytes.short();
  const position = bytes.point();
  bytes.take(6);
  const isChargeSet = (bytes.u8() & 0x06) !== 0;
  bytes.u8();
  const fragment = bytes.bool() ? readMolecule(bytes, depth + 1) : undefined;
  const label = decodeText(bytes.short().all()).trim();
  const atom: Sk2Atom = {
    element,
    charge,
    isChargeSet,
    isotope: isotope > 0 && isotope <= MAX_ISOTOPE ? isotope : undefined,
    position,
    label,
    fragment,
    ties: [],
  };
  // Damage in what follows does no harm to the atom.
  attempt(() => readAtomTail(atom, bytes, flags));

  // A minus is written like this, and the charge itself may be known too.
  if (charge < 0) {
    atom.label = atom.label.replace(/~+$/, '');
  }
  atom.label = toUnicode(atom.label.replace(/~/g, '-'));
  return atom;
}

function readAtomTail(atom: Sk2Atom, bytes: Sk2Bytes, flags: number): void {
  if (atom.label) bytes.take(3);
  if (flags & 0x04) bytes.take(1);
  if (flags & 0x02) bytes.take(2);
  if (flags & 0x08) {
    atom.ties = bytes.list(bytes.i16(), () => readTie(bytes));
  }
  if (flags & 0x20) bytes.take(16);
  if (flags & 0x80) {
    const copies = bytes.counted();
    copies.u8();
    const bits = copies.u8();
    if (bits & 1) copies.long();
    if (bits & 8) {
      const copy = decodeUtf8(copies.long().all());
      if (copy !== null) atom.label = copy.trim();
    }
  }
}

function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** One of a pair of brackets */
export interface Sk2Bracket {
  type: number;
  corners: Vec2[];
  /** How far it goes around the corner */
  depth: number;
  tie: string;
  label: string;
}

export function readBracket(bytes: Sk2Bytes): Sk2Bracket {
  bytes.take(7);
  const type = bytes.u8();
  const corners = readPath(bytes).nodes.map(({ at }) => at);
  if (corners.length !== 4) {
    throw new Sk2Error('This ChemSketch file is damaged.');
  }
  const depth = Math.abs(bytes.f32());
  bytes.bool();
  const tie = readTie(bytes);
  bytes.take(2);
  const label = decodeText(bytes.short().all()).trim();
  return { type, corners, depth, tie, label };
}

export interface Sk2Run {
  text: string;
  font: Sk2Font;
}

export interface Sk2Text {
  min: Vec2;
  max: Vec2;
  lines: Sk2Run[][];
}

export function readText(bytes: Sk2Bytes, styles: Sk2Style[]): Sk2Text {
  const version = bytes.u8();
  const styleIds = bytes.list(bytes.i16(), bytes.i16);
  if (bytes.bool()) bytes.point();
  const min = bytes.point();
  const max = bytes.point();
  bytes.take(8 + 32 + 3);

  const readRun = (): Sk2Run => {
    bytes.i16();
    const length = bytes.i16();
    bytes.i16();
    const font = styles[styleIds[bytes.i16()]]?.font ?? PLAIN_FONT;
    return { font, text: decodeText(bytes.take(length), font.isSymbol) };
  };
  const readLine = () => {
    bytes.i16();
    const count = bytes.i32();
    bytes.take(6);
    return bytes.list(count, readRun);
  };
  const paragraphCount = bytes.i32();
  bytes.i32();
  const lines = bytes
    .list(paragraphCount, () => {
      bytes.i16();
      const count = bytes.i32();
      bytes.i16();
      return bytes.list(count, readLine);
    })
    .flat();

  if (version & 2) {
    attempt(() =>
      lines.flat().forEach((run) => {
        const copy = bytes.long().all();
        const text = copy.length > 0 ? decodeUtf8(copy) : null;
        if (text !== null) run.text = toUnicode(text);
      }),
    );
  }
  return { min: Vec2.min(min, max), max: Vec2.max(min, max), lines };
}

export type Sk2Object = { type: number; content: Sk2Bytes };

export interface Sk2Page {
  height: number;
  styles: Sk2Style[];
  objects: Sk2Bytes;
  objectCount: number;
}

export function readPages(file: Uint8Array): Sk2Page[] {
  if (!isSk2(file)) {
    throw new Sk2Error('This is not a ChemSketch file.');
  }
  const bytes = new Sk2Bytes(file);
  bytes.short();
  bytes.short();
  const document = bytes.long();
  document.u8();
  return document.list(document.i16(), () => readPage(document.long()));
}

function readPage(page: Sk2Bytes): Sk2Page {
  page.u8();
  if (page.bool()) page.short();
  const info = page.long();
  info.take(6);
  const height = Math.max(info.i16(), 0);
  const objects = page.long();
  objects.take(3);
  const styleCount = objects.i16();
  const objectCount = objects.i16();
  const styles = objects.list(styleCount, () => {
    const { type, content } = objects.record();
    return attempt(() => readStyle(type, content)) ?? {};
  });
  return { height, styles, objects, objectCount };
}

/** The objects of a page or group, with groups in it taken apart */
export function forEachObject(
  bytes: Sk2Bytes,
  count: number,
  callback: (object: Sk2Object) => void,
  onDamaged: () => void,
  depth = 0,
): void {
  for (let i = 0; i < count; i++) {
    const object = bytes.record();
    const isRead = attempt(() => {
      const { type, content } = object;
      if (type === 32 && depth < MAX_DEPTH) {
        content.u8();
        const inner = content.i16();
        forEachObject(content, inner, callback, onDamaged, depth + 1);
      } else {
        callback(object);
      }
      return true;
    });
    if (!isRead) onDamaged();
  }
}
