import {
  convertSk2ToKet,
  isSk2,
  KetSerializer,
  Sk2Error,
} from 'domain/serializers';
import type { Struct } from 'domain/entities';
import { RxnArrowMode } from 'domain/entities';
import { SK2_FILES } from './sk2Files';

const getBytes = (name: keyof typeof SK2_FILES) =>
  Uint8Array.from(atob(SK2_FILES[name]), (char) => char.charCodeAt(0));

function read(name: keyof typeof SK2_FILES): Struct {
  const { ket, leftOut } = convertSk2ToKet(getBytes(name));
  expect(leftOut).toEqual([]);
  return new KetSerializer().deserialize(ket);
}

const values = <T>(pool: { values: () => Iterable<T> }) => [...pool.values()];

describe('ChemSketch files', () => {
  it('have atoms and bonds', () => {
    const struct = read('atomsAndBonds');
    const atoms = values(struct.atoms);
    expect(atoms.map(({ label }) => label)).toEqual(
      'C N O C Cl Mn H R# OTs'.split(' '),
    );
    // ChemSketch made up the charge of the metal.
    expect(atoms.map(({ charge }) => charge ?? 0)).toEqual([
      0, 1, -1, 0, 0, 0, 0, 0, -1,
    ]);
    expect(atoms[3].isotope).toBe(13);
    expect(atoms[6].isotope).toBe(2);
    expect(atoms[7].rglabel).toBe(2);
    expect(atoms[5].pp.x).toBeCloseTo(3);
    expect(atoms[5].pp.y).toBeCloseTo(2);
    expect(
      values(struct.bonds).map(({ begin, end, type, stereo }) => [
        begin,
        end,
        type,
        stereo,
      ]),
    ).toEqual([
      [0, 1, 2, 0],
      [1, 2, 1, 1],
      [0, 3, 1, 6],
      [1, 4, 1, 4],
      [2, 5, 9, 0],
      [3, 6, 3, 0],
      [4, 7, 1, 0],
    ]);
  });

  it('have rings and chains with electrons that are spread', () => {
    const ring = read('ring');
    expect(ring.atoms.size).toBe(6);
    expect(values(ring.bonds).map(({ type }) => type)).toEqual(
      new Array(6).fill(4),
    );
    const chain = read('openChain');
    expect(values(chain.bonds).map(({ type }) => type)).toEqual([
      2, 1, 2, 1, 2,
    ]);
    expect(values(chain.atoms).filter(({ charge }) => charge)).toHaveLength(1);
  });

  it('have metals over rings', () => {
    const struct = read('metalOverRing');
    expect(struct.atoms.size).toBe(7);
    expect(values(struct.attachmentGroups)).toHaveLength(1);
    expect(struct.bonds.size).toBe(7);
  });

  it('have labels with a structure, which become folded groups', () => {
    const struct = read('label');
    expect(values(struct.atoms).map(({ label }) => label)).toEqual(
      'C C O O'.split(' '),
    );
    const [group] = values(struct.sgroups);
    expect(group.type).toBe('SUP');
    expect(group.data.name).toBe('CO2H');
    expect(group.atoms).toEqual([1, 2, 3]);
    expect(group.isExpanded()).toBe(false);
  });

  it('have labels in labels, which keep their bonds', () => {
    const { atoms, bonds } = read('labelInLabel');
    const bond = values(bonds).find(({ begin, end }) => begin * end === 0);
    const other = bond?.begin === 0 ? bond.end : bond?.begin;
    expect(atoms.get(other ?? -1)?.label).toBe('O');
  });

  it('have brackets, which become repeating units', () => {
    const [group] = values(read('repeatingUnit').sgroups);
    expect(group.type).toBe('SRU');
    expect(group.data.subscript).toBe('n');
    expect(group.atoms).toEqual([1, 2]);
  });

  it('have arrows and shapes', () => {
    const arrows = values(read('arrows').rxnArrows);
    expect(arrows.map(({ mode, pos }) => [mode, Math.round(pos[1].x)])).toEqual(
      [
        [RxnArrowMode.FilledTriangle, 3],
        [RxnArrowMode.FilledTriangle, 1],
        [RxnArrowMode.BothEndsFilledTriangle, 3],
        [RxnArrowMode.EquilibriumFilledTriangle, 3],
        [RxnArrowMode.Retrosynthetic, 3],
      ],
    );
    const struct = read('curvesAndShapes');
    const [curve] = values(struct.rxnArrows);
    expect(curve.mode).toBe(RxnArrowMode.EllipticalArcFilledTriangle);
    expect(curve.height).toBeCloseTo(1);
    expect(values(struct.simpleObjects).map(({ mode }) => mode)).toEqual(
      'rectangle ellipse line line line'.split(' '),
    );
  });

  it('have texts', () => {
    const { ket } = convertSk2ToKet(getBytes('texts'));
    const { root } = JSON.parse(ket);
    const texts = root.nodes.filter(({ type }) => type === 'text');
    const getPlain = ({ paragraphs }) =>
      paragraphs[0].parts.map(({ text }) => text).join('');
    // The second plus is the charge of an atom.
    expect(texts.map(getPlain)).toEqual(['H2O… Δ', '+']);
    expect(texts[0].paragraphs[0].parts[1].subscript).toBe(true);
    expect(root.nodes.filter(({ type }) => type === 'plus')).toHaveLength(1);
  });

  it('may have parts that are not known', () => {
    const { ket, leftOut } = convertSk2ToKet(getBytes('unknownParts'));
    expect(new KetSerializer().deserialize(ket).atoms.size).toBe(1);
    expect([...leftOut].sort()).toEqual(['damaged', 'object', 'unknown']);
  });

  it('are told from others', () => {
    expect(isSk2(getBytes('texts'))).toBe(true);
    expect(isSk2(new Uint8Array([1, 2]))).toBe(false);
    expect(() => convertSk2ToKet(new Uint8Array([1, 2]))).toThrow(Sk2Error);
  });

  it('give an error or a drawing when they are damaged', () => {
    const file = getBytes('allSorts');
    let seed = 1;
    const below = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    for (let round = 0; round < 1000; round++) {
      const bytes = file.slice(0, round % 5 ? file.length : below(file.length));
      for (let i = 0; i < 3 && bytes.length > 0; i++) {
        bytes[below(bytes.length)] = [0, 1, 0x7f, 0x80, 0xff, below(256)][
          below(6)
        ];
      }
      try {
        convertSk2ToKet(bytes);
      } catch (error) {
        if (!(error instanceof Sk2Error)) throw error;
      }
    }
  });
});
