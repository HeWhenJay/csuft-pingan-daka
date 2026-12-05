export type QrSvgOptions = {
  size?: number;
  margin?: number;
  fg?: string;
  bg?: string;
};

type EccLevel = 'M' | 'L';

type VersionSpec = {
  version: number;
  ecc: EccLevel;
  formatEccBits: number; // ISO/IEC 18004 Table 12: L=0b01 (1), M=0b00 (0)
  totalDataCodewords: number;
  numBlocks: number;
  dataPerBlock: number;
  ecPerBlock: number;
  maxBytePayload: number;
  alignmentCenters: readonly number[];
};

// ISO/IEC 18004 Table 7 & Table 9 (Versions 1..6, Byte mode 8-bit length header)
// Prefer Level M first for better scan resilience, fall back to Level L for 107..134 byte URLs.
const VERSION_SPECS: readonly VersionSpec[] = [
  // Level M
  { version: 1, ecc: 'M', formatEccBits: 0b00, totalDataCodewords: 16, numBlocks: 1, dataPerBlock: 16, ecPerBlock: 10, maxBytePayload: 14, alignmentCenters: [] },
  { version: 2, ecc: 'M', formatEccBits: 0b00, totalDataCodewords: 28, numBlocks: 1, dataPerBlock: 28, ecPerBlock: 16, maxBytePayload: 26, alignmentCenters: [6, 18] },
  { version: 3, ecc: 'M', formatEccBits: 0b00, totalDataCodewords: 44, numBlocks: 1, dataPerBlock: 44, ecPerBlock: 26, maxBytePayload: 42, alignmentCenters: [6, 22] },
  { version: 4, ecc: 'M', formatEccBits: 0b00, totalDataCodewords: 64, numBlocks: 2, dataPerBlock: 32, ecPerBlock: 18, maxBytePayload: 62, alignmentCenters: [6, 26] },
  { version: 5, ecc: 'M', formatEccBits: 0b00, totalDataCodewords: 86, numBlocks: 2, dataPerBlock: 43, ecPerBlock: 24, maxBytePayload: 84, alignmentCenters: [6, 30] },
  { version: 6, ecc: 'M', formatEccBits: 0b00, totalDataCodewords: 108, numBlocks: 4, dataPerBlock: 27, ecPerBlock: 16, maxBytePayload: 106, alignmentCenters: [6, 34] },
  // Level L fallback for longer payloads (107..134 bytes)
  { version: 6, ecc: 'L', formatEccBits: 0b01, totalDataCodewords: 136, numBlocks: 2, dataPerBlock: 68, ecPerBlock: 18, maxBytePayload: 134, alignmentCenters: [6, 34] },
];

/* -------------------------------------------------------------------------- */
/*  GF(256) Arithmetic & Reed-Solomon Generator (Polynomial 0x11D)            */
/* -------------------------------------------------------------------------- */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if ((x & 0x100) !== 0) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = buildRsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    for (let j = 0; j < ecLen - 1; j++) {
      rem[j] = rem[j + 1]!;
    }
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

/* -------------------------------------------------------------------------- */
/*  Bit Stream & Interleaving                                                 */
/* -------------------------------------------------------------------------- */

function selectVersionSpec(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS) {
    if (byteLength <= spec.maxBytePayload) {
      return spec;
    }
  }
  throw new Error(
    `QR payload too long (${byteLength} UTF-8 bytes; max supported for Version 6 is 134 bytes)`,
  );
}

function encodeByteModeCodewords(payload: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (value: number, width: number): void => {
    for (let i = width - 1; i >= 0; i--) {
      bits.push((value >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for Versions 1..9
  pushBits(payload.length, 8);
  for (const byte of payload) {
    pushBits(byte, 8);
  }

  const capacityBits = spec.totalDataCodewords * 8;
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = new Uint8Array(spec.totalDataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bits[i + b]!;
    }
    codewords[byteIdx++] = val;
  }

  // Pad with alternating 0xEC and 0x11
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < spec.totalDataCodewords) {
    codewords[byteIdx++] = padBytes[padIdx & 1]!;
    padIdx++;
  }

  return codewords;
}

function interleaveCodewords(dataCodewords: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];

  for (let b = 0; b < spec.numBlocks; b++) {
    const start = b * spec.dataPerBlock;
    const block = dataCodewords.subarray(start, start + spec.dataPerBlock);
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecPerBlock));
  }

  const totalLen = spec.totalDataCodewords + spec.numBlocks * spec.ecPerBlock;
  const output = new Uint8Array(totalLen);
  let offset = 0;

  for (let i = 0; i < spec.dataPerBlock; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      output[offset++] = dataBlocks[b]![i]!;
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.numBlocks; b++) {
      output[offset++] = ecBlocks[b]![i]!;
    }
  }

  return output;
}

/* -------------------------------------------------------------------------- */
/*  QR Matrix Construction, Masking & ISO Penalty Scoring                     */
/* -------------------------------------------------------------------------- */

function createMatrix(size: number): Uint8Array[] {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function cloneMatrix(src: Uint8Array[]): Uint8Array[] {
  return src.map((row) => Uint8Array.from(row));
}

function setFunctionModule(
  modules: Uint8Array[],
  isFunc: Uint8Array[],
  r: number,
  c: number,
  dark: boolean,
): void {
  const n = modules.length;
  if (r < 0 || c < 0 || r >= n || c >= n) return;
  modules[r]![c] = dark ? 1 : 0;
  isFunc[r]![c] = 1;
}

function drawFinderPattern(
  modules: Uint8Array[],
  isFunc: Uint8Array[],
  topRow: number,
  leftCol: number,
): void {
  // 7x7 finder plus 1-module white separator border
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = topRow + dr;
      const c = leftCol + dc;
      if (r < 0 || c < 0 || r >= modules.length || c >= modules.length) {
        continue;
      }
      const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      const dark = inFinder && (dist === 0 || dist === 1 || dist === 3);
      setFunctionModule(modules, isFunc, r, c, dark);
    }
  }
}

function drawAlignmentPattern(
  modules: Uint8Array[],
  isFunc: Uint8Array[],
  centerRow: number,
  centerCol: number,
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunctionModule(modules, isFunc, centerRow + dr, centerCol + dc, dist !== 1);
    }
  }
}

function drawFunctionPatterns(
  modules: Uint8Array[],
  isFunc: Uint8Array[],
  spec: VersionSpec,
): void {
  const n = modules.length;

  // Timing patterns (row 6 and col 6)
  for (let i = 0; i < n; i++) {
    setFunctionModule(modules, isFunc, 6, i, i % 2 === 0);
    setFunctionModule(modules, isFunc, i, 6, i % 2 === 0);
  }

  // Three finder patterns + separators
  drawFinderPattern(modules, isFunc, 0, 0);
  drawFinderPattern(modules, isFunc, 0, n - 7);
  drawFinderPattern(modules, isFunc, n - 7, 0);

  // Alignment patterns (skip corners overlapping finder patterns)
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const isTopLeft = i === 0 && j === 0;
      const isTopRight = i === 0 && j === centers.length - 1;
      const isBottomLeft = i === centers.length - 1 && j === 0;
      if (isTopLeft || isTopRight || isBottomLeft) continue;
      drawAlignmentPattern(modules, isFunc, centers[i]!, centers[j]!);
    }
  }

  // Reserve format info areas (will be written per mask) + fixed dark module
  drawFormatBits(modules, isFunc, spec.formatEccBits, 0);
}

function computeFormatBits(formatEccBits: number, mask: number): number {
  const data = ((formatEccBits & 0b11) << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if (((rem >>> (i + 10)) & 1) !== 0) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function drawFormatBits(
  modules: Uint8Array[],
  isFunc: Uint8Array[],
  formatEccBits: number,
  mask: number,
): void {
  const n = modules.length;
  const bits = computeFormatBits(formatEccBits, mask);
  const bitAt = (idx: number): boolean => ((bits >>> idx) & 1) !== 0;

  // Copy 1: around top-left finder (bit 14 at (8,0) .. bit 0 at (0,8))
  for (let i = 0; i <= 5; i++) {
    setFunctionModule(modules, isFunc, 8, i, bitAt(14 - i));
  }
  setFunctionModule(modules, isFunc, 8, 7, bitAt(8));
  setFunctionModule(modules, isFunc, 8, 8, bitAt(7));
  setFunctionModule(modules, isFunc, 7, 8, bitAt(6));
  for (let i = 0; i <= 5; i++) {
    setFunctionModule(modules, isFunc, 5 - i, 8, bitAt(5 - i));
  }

  // Copy 2: bottom-left vertical (bit 14 at (n-1,8) .. bit 8 at (n-7,8))
  for (let i = 0; i < 7; i++) {
    setFunctionModule(modules, isFunc, n - 1 - i, 8, bitAt(14 - i));
  }
  // Always-dark module at (n - 8, 8)
  setFunctionModule(modules, isFunc, n - 8, 8, true);

  // Copy 2: top-right horizontal (bit 7 at (8,n-8) .. bit 0 at (8,n-1))
  for (let i = 0; i < 8; i++) {
    setFunctionModule(modules, isFunc, 8, n - 8 + i, bitAt(7 - i));
  }
}

function placeCodewords(
  modules: Uint8Array[],
  isFunc: Uint8Array[],
  codewords: Uint8Array,
): void {
  const n = modules.length;
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;

  for (let rightCol = n - 1; rightCol >= 1; rightCol -= 2) {
    // Skip vertical timing column 6
    if (rightCol === 6) {
      rightCol = 5;
    }
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = rightCol - dx;
        if (isFunc[r]![c] !== 0) continue;
        let dark = 0;
        if (bitIdx < totalBits) {
          const byte = codewords[bitIdx >>> 3]!;
          dark = (byte >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[r]![c] = dark;
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(
  baseModules: Uint8Array[],
  isFunc: Uint8Array[],
  formatEccBits: number,
  mask: number,
): Uint8Array[] {
  const n = baseModules.length;
  const out = cloneMatrix(baseModules);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (isFunc[r]![c] === 0 && maskCondition(mask, r, c)) {
        out[r]![c] = out[r]![c]! ^ 1;
      }
    }
  }
  drawFormatBits(out, isFunc, formatEccBits, mask);
  return out;
}

function countFinderLikePatterns(line: Uint8Array): number {
  const n = line.length;
  let hits = 0;
  // Pattern A: 10111010000, Pattern B: 00001011101
  const patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let i = 0; i <= n - 11; i++) {
    let matchA = true;
    let matchB = true;
    for (let k = 0; k < 11; k++) {
      const v = line[i + k]!;
      if (v !== patA[k]) matchA = false;
      if (v !== patB[k]) matchB = false;
      if (!matchA && !matchB) break;
    }
    if (matchA || matchB) hits++;
  }
  return hits;
}

function evaluatePenalty(modules: Uint8Array[]): number {
  const n = modules.length;
  let penalty = 0;

  // Rule 1: Runs of >= 5 same-color modules (horizontal & vertical)
  const colLine = new Uint8Array(n);
  for (let r = 0; r < n; r++) {
    const row = modules[r]!;
    let runColor = row[0]!;
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (row[c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = row[c]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
    penalty += countFinderLikePatterns(row) * 40;
  }

  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n; r++) {
      colLine[r] = modules[r]![c]!;
    }
    let runColor = colLine[0]!;
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (colLine[r] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = colLine[r]!;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
    penalty += countFinderLikePatterns(colLine) * 40;
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r]![c]!;
      if (v === modules[r]![c + 1] && v === modules[r + 1]![c] && v === modules[r + 1]![c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 4: Dark/light ratio balance
  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r]![c] === 1) darkCount++;
    }
  }
  const total = n * n;
  const deviation = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += deviation * 10;

  return penalty;
}

function encodeQrMatrix(text: string): Uint8Array[] {
  const payload = new TextEncoder().encode(text);
  const spec = selectVersionSpec(payload.length);
  const dataCodewords = encodeByteModeCodewords(payload, spec);
  const interleaved = interleaveCodewords(dataCodewords, spec);

  const size = 17 + 4 * spec.version;
  const baseModules = createMatrix(size);
  const isFunc = createMatrix(size);

  drawFunctionPatterns(baseModules, isFunc, spec);
  placeCodewords(baseModules, isFunc, interleaved);

  let bestMatrix = applyMask(baseModules, isFunc, spec.formatEccBits, 0);
  let bestPenalty = evaluatePenalty(bestMatrix);

  for (let mask = 1; mask < 8; mask++) {
    const candidate = applyMask(baseModules, isFunc, spec.formatEccBits, mask);
    const penalty = evaluatePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = candidate;
    }
  }

  return bestMatrix;
}

/* -------------------------------------------------------------------------- */
/*  Public SVG Generator                                                      */
/* -------------------------------------------------------------------------- */

function escapeSvgAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function generateQrSvg(text: string, options?: QrSvgOptions): string {
  const matrix = encodeQrMatrix(text);
  const n = matrix.length;
  const margin = Math.max(0, Math.floor(options?.margin ?? 4));
  const viewSize = n + margin * 2;
  const size = Math.max(64, Math.floor(options?.size ?? 240));
  const fg = escapeSvgAttr(options?.fg ?? '#111827');
  const bg = escapeSvgAttr(options?.bg ?? '#FFFFFF');

  // Merge adjacent horizontal runs per row into compact SVG path commands
  const pathParts: string[] = [];
  for (let r = 0; r < n; r++) {
    const row = matrix[r]!;
    let c = 0;
    while (c < n) {
      if (row[c] !== 1) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && row[c] === 1) {
        c++;
      }
      const runWidth = c - start;
      pathParts.push(`M${start + margin} ${r + margin}h${runWidth}v1h-${runWidth}z`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${viewSize}" height="${viewSize}" fill="${bg}"/><path d="${pathParts.join('')}" fill="${fg}"/></svg>`;
}
