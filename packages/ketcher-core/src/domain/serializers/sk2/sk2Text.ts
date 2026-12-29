const LARGE = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ';
const SMALL = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
const SIGNS = new Map(
  Object.entries({
    0xa3: '≤',
    0xa5: '∞',
    0xab: '↔',
    0xac: '←',
    0xad: '↑',
    0xae: '→',
    0xaf: '↓',
    0xb0: '°',
    0xb1: '±',
    0xb3: '≥',
    0xb4: '×',
    0xb6: '∂',
    0xb7: '•',
    0xb8: '÷',
    0xb9: '≠',
    0xba: '≡',
    0xbb: '≈',
    0xc5: '⊕',
  }).map(([code, sign]) => [Number(code), sign]),
);
/** Where Windows puts the Symbol font in Unicode */
const SYMBOL_START = 0xf000;

/** What a byte stands for in the Symbol font */
function getSymbol(code: number): string {
  const char = String.fromCharCode(code);
  if (/[A-Z]/.test(char)) return LARGE[code - 'A'.charCodeAt(0)];
  if (/[a-z]/.test(char)) return SMALL[code - 'a'.charCodeAt(0)];
  return SIGNS.get(code) ?? char;
}

function withoutControls(text: string): string {
  return text.replace(/\p{Cc}/gu, '');
}

/** Text without another copy is in the code page of its font. */
export function decodeText(bytes: Uint8Array, isSymbol = false): string {
  return withoutControls(
    isSymbol
      ? Array.from(bytes, getSymbol).join('')
      : new TextDecoder('windows-1252').decode(bytes),
  );
}

/**
 * Letters of the Symbol font have places of their own in what should be Unicode.
 */
export function toUnicode(text: string): string {
  return withoutControls(
    text.replace(/[\uf020-\uf0ff]/g, (char) =>
      getSymbol(char.charCodeAt(0) - SYMBOL_START),
    ),
  );
}
