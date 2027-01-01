/**
 * Pure-JS scannable QR Code renderer (zero native dependencies).
 * Implements ISO/IEC 18004 Version 1 (21x21) and Version 2 (25x25),
 * Byte mode, Error Correction Level L, Reed-Solomon GF(256), mask 0.
 * Fits payloads up to 32 UTF-8 bytes (ideal for 6-char Peer IDs).
 */
import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';

// GF(256) log/exp tables with primitive polynomial 0x11d
const EXP = new Array(512);
const LOG = new Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const msg = data.slice().concat(new Array(ecCount).fill(0));
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return msg.slice(data.length);
}

// Precomputed BCH(15,5) format string for EC level L (01) + mask 0 (000) -> 0x77c4
const FORMAT_BITS_L_M0 = 0x77c4;

// Version capacities for EC Level L, Byte mode
const VERSIONS = [
  { version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, maxBytes: 17, align: [] },
  { version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, maxBytes: 32, align: [18] },
];

function stringToBytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return bytes;
}

function buildCodewords(text, spec) {
  const payload = stringToBytes(text).slice(0, spec.maxBytes);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Byte mode indicator (0100) + 8-bit length (for V1-V9)
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);

  // Terminator (up to 4 zero bits)
  const totalBits = spec.dataCodewords * 8;
  for (let i = 0; i < 4 && bits.length < totalBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }

  // Pad codewords alternating 0xEC, 0x11
  let padIdx = 0;
  while (data.length < spec.dataCodewords) {
    data.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx++;
  }

  const ec = rsEncode(data, spec.ecCodewords);
  return data.concat(ec);
}

export function generateQrMatrix(value) {
  const text = String(value || '------');
  const rawBytes = stringToBytes(text);
  const spec = rawBytes.length <= VERSIONS[0].maxBytes ? VERSIONS[0] : VERSIONS[1];
  const size = spec.size;

  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

  const setModule = (r, c, val, isFunc = true) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = !!val;
    if (isFunc) reserved[r][c] = true;
  };

  const placeFinder = (top, left) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inBorder = r === -1 || r === 7 || c === -1 || c === 7;
        const isDark = !inBorder && (
          r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)
        );
        setModule(rr, cc, isDark, true);
      }
    }
  };

  const placeAlignment = (cr, cc) => {
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const dist = Math.max(Math.abs(r), Math.abs(c));
        setModule(cr + r, cc + c, dist === 2 || dist === 0, true);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }

  // Alignment pattern (Version 2)
  for (const a of spec.align) {
    placeAlignment(a, a);
  }

  // Dark module
  setModule(4 * spec.version + 9, 8, true, true);

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // Place data & EC bits in zigzag columns
  const codewords = buildCodewords(text, spec);
  const allBits = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
  }

  let bitIdx = 0;
  let goingUp = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = goingUp ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (reserved[r][c]) continue;
        const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
        // Mask pattern 0: (r + c) % 2 === 0
        const masked = ((r + c) % 2 === 0) ? (bit ^ 1) : bit;
        modules[r][c] = masked === 1;
      }
    }
    goingUp = !goingUp;
  }

  // Write format information bits (MSB first)
  const formatBit = (i) => ((FORMAT_BITS_L_M0 >> i) & 1) === 1;
  // Top-left copy
  for (let i = 0; i <= 5; i++) modules[8][i] = formatBit(14 - i);
  modules[8][7] = formatBit(8);
  modules[8][8] = formatBit(7);
  modules[7][8] = formatBit(6);
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = formatBit(5 - i);
  // Bottom-left and top-right copy
  for (let i = 0; i <= 6; i++) modules[size - 1 - i][8] = formatBit(14 - i);
  for (let i = 0; i <= 7; i++) modules[8][size - 8 + i] = formatBit(7 - i);

  return modules;
}

export default function QrCode({
  value = '',
  size = 160,
  color = '#0a0a0f',
  backgroundColor = '#ffffff',
  quietZone = 2,
}) {
  const matrix = useMemo(() => generateQrMatrix(value), [value]);
  const totalModules = matrix.length + quietZone * 2;
  const cellSize = Math.floor(size / totalModules) || 4;
  const actualSize = cellSize * totalModules;

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: actualSize,
          height: actualSize,
          backgroundColor,
          padding: quietZone * cellSize,
        },
      ]}
      accessibilityLabel={'QR code for ' + String(value)}
      accessibilityRole="image"
    >
      {matrix.map((row, rIdx) => (
        <View key={'r_' + rIdx} style={styles.row}>
          {row.map((dark, cIdx) => (
            <View
              key={'c_' + cIdx}
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: dark ? color : backgroundColor,
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: 12,
    overflow: 'hidden',
    alignSelf: 'center',
  },
  row: {
    flexDirection: 'row',
  },
});
