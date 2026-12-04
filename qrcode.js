// =============================================================================
// SimpleQR — Sıfır asılılıqlı, tam oflayn QR-kod generatoru (Versiya 1-10, Level M)
// Bayt rejimi (UTF-8) ilə 213 bayta qədər sabit URL-ləri dəstəkləyir.
// =============================================================================
(function (global) {
  "use strict";

  // GF(256) cədvəlləri (primitiv polinom: x^8 + x^4 + x^3 + x^2 + 1 => 0x11D)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGaloisField() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) {
        x ^= 0x11d;
      }
    }
    for (let i = 255; i < 512; i++) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function polyMul(p, q) {
    const res = new Uint8Array(p.length + q.length - 1);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        res[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return res;
  }

  function rsGeneratorPoly(degree) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      g = polyMul(g, new Uint8Array([1, GF_EXP[i]]));
    }
    return g;
  }

  function rsComputeRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const buffer = new Uint8Array(data.length + ecCount);
    buffer.set(data, 0);
    for (let i = 0; i < data.length; i++) {
      const factor = buffer[i];
      if (factor !== 0) {
        for (let j = 0; j < gen.length; j++) {
          buffer[i + j] ^= gfMul(gen[j], factor);
        }
      }
    }
    return buffer.slice(data.length);
  }

  // Versiya 1..10 Error Correction Level M parametrləri (ISO/IEC 18004)
  // blocks: [count, dataCodewordsPerBlock]
  const VERSION_SPECS_M = {
    1:  { total: 26,  ecPerBlock: 10, remainder: 0, align: [],           blocks: [[1, 16]] },
    2:  { total: 44,  ecPerBlock: 16, remainder: 7, align: [6, 18],      blocks: [[1, 28]] },
    3:  { total: 70,  ecPerBlock: 26, remainder: 7, align: [6, 22],      blocks: [[1, 44]] },
    4:  { total: 100, ecPerBlock: 18, remainder: 7, align: [6, 26],      blocks: [[2, 32]] },
    5:  { total: 134, ecPerBlock: 24, remainder: 7, align: [6, 30],      blocks: [[2, 43]] },
    6:  { total: 172, ecPerBlock: 16, remainder: 7, align: [6, 34],      blocks: [[4, 27]] },
    7:  { total: 196, ecPerBlock: 18, remainder: 0, align: [6, 22, 38],  blocks: [[4, 31]] },
    8:  { total: 242, ecPerBlock: 22, remainder: 0, align: [6, 24, 42],  blocks: [[2, 38], [2, 39]] },
    9:  { total: 292, ecPerBlock: 22, remainder: 0, align: [6, 26, 46],  blocks: [[3, 36], [2, 37]] },
    10: { total: 346, ecPerBlock: 26, remainder: 0, align: [6, 28, 50],  blocks: [[4, 43], [1, 44]] }
  };

  function encodeUtf8(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str);
    }
    const utf8 = unescape(encodeURIComponent(str));
    const arr = new Uint8Array(utf8.length);
    for (let i = 0; i < utf8.length; i++) {
      arr[i] = utf8.charCodeAt(i);
    }
    return arr;
  }

  function selectVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const spec = VERSION_SPECS_M[v];
      const dataCodewords = spec.blocks.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
      const countBits = v <= 9 ? 8 : 16;
      const availableBytes = Math.floor((dataCodewords * 8 - 4 - countBits) / 8);
      if (byteLen <= availableBytes) {
        return { version: v, spec, dataCodewords, countBits };
      }
    }
    throw new Error("URL QR-kod üçün həddindən artıq uzundur (maksimum 213 bayt).");
  }

  function buildCodewords(bytes, versionInfo) {
    const { spec, dataCodewords, countBits } = versionInfo;
    const bits = [];

    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Mode: Byte (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, countBits);
    for (let i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    const totalDataBits = dataCodewords * 8;
    const terminatorLen = Math.min(4, totalDataBits - bits.length);
    pushBits(0, terminatorLen);

    while (bits.length % 8 !== 0) {
      bits.push(0);
    }

    const dataBytes = new Uint8Array(dataCodewords);
    for (let i = 0; i < bits.length / 8; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) {
        b = (b << 1) | bits[i * 8 + j];
      }
      dataBytes[i] = b;
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    for (let i = bits.length / 8; i < dataCodewords; i++) {
      dataBytes[i] = padBytes[padIdx % 2];
      padIdx++;
    }

    // Bloklara bölmə və Reed-Solomon əlavə etmə
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, dc] of spec.blocks) {
      for (let b = 0; b < count; b++) {
        const slice = dataBytes.slice(offset, offset + dc);
        offset += dc;
        dataBlocks.push(slice);
        ecBlocks.push(rsComputeRemainder(slice, spec.ecPerBlock));
      }
    }

    // İnterleaving (növbəli düzmə)
    const result = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) {
        if (i < blk.length) result.push(blk[i]);
      }
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (const blk of ecBlocks) {
        result.push(blk[i]);
      }
    }

    return result;
  }

  function createMatrix(version) {
    const size = 21 + 4 * (version - 1);
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));

    function setFn(r, c, val) {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = val;
        isFunction[r][c] = true;
      }
    }

    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const isBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
          const isOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFn(r, c, !isBorder && (isOuter || isInner));
        }
      }
    }

    function drawAlignment(centerR, centerC) {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(centerR + dr, centerC + dc, dist !== 1);
        }
      }
    }

    // 3 Finder pattern
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const alignCoords = VERSION_SPECS_M[version].align;
    for (const r of alignCoords) {
      for (const c of alignCoords) {
        const overlapsTL = r <= 8 && c <= 8;
        const overlapsTR = r <= 8 && c >= size - 8;
        const overlapsBL = r >= size - 8 && c <= 8;
        if (!overlapsTL && !overlapsTR && !overlapsBL) {
          drawAlignment(r, c);
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const dark = i % 2 === 0;
      if (!isFunction[6][i]) setFn(6, i, dark);
      if (!isFunction[i][6]) setFn(i, 6, dark);
    }

    // Dark module
    setFn(size - 8, 8, true);

    // Reserve Format info areas
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        isFunction[8][i] = true;
        isFunction[i][8] = true;
      }
    }
    for (let i = size - 8; i < size; i++) {
      isFunction[8][i] = true;
      isFunction[i][8] = true;
    }

    // Version info for V7+
    if (version >= 7) {
      let rem = version;
      for (let i = 0; i < 12; i++) {
        rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      }
      const bits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((bits >>> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFn(a, b, bit);
        setFn(b, a, bit);
      }
    }

    return { size, modules, isFunction };
  }

  function placeData(matrix, codewords) {
    const { size, modules, isFunction } = matrix;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;

    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let lr = 0; lr < 2; lr++) {
          const c = right - lr;
          if (!isFunction[r][c]) {
            let bit = false;
            if (bitIdx < totalBits) {
              const byte = codewords[bitIdx >>> 3];
              bit = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            modules[r][c] = bit;
          }
        }
      }
      upward = !upward;
    }
  }

  function applyMask(modules, isFunction, maskId) {
    const size = modules.length;
    const masked = modules.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (isFunction[r][c]) continue;
        let invert = false;
        switch (maskId) {
          case 0: invert = (r + c) % 2 === 0; break;
          case 1: invert = r % 2 === 0; break;
          case 2: invert = c % 3 === 0; break;
          case 3: invert = (r + c) % 3 === 0; break;
          case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
          case 5: invert = ((r * c) % 2) + ((r * c) % 3) === 0; break;
          case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
          case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        }
        if (invert) masked[r][c] = !masked[r][c];
      }
    }
    return masked;
  }

  function drawFormatInfo(modules, maskId) {
    const size = modules.length;
    // Level M = 00
    const data = (0b00 << 3) | maskId;
    let rem = data;
    for (let i = 0; i < 10; i++) {
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    }
    const bits = ((data << 10) | rem) ^ 0x5412;

    for (let i = 0; i < 15; i++) {
      const bit = ((bits >>> i) & 1) === 1;
      // Vertical
      if (i < 6) modules[i][8] = bit;
      else if (i < 8) modules[i + 1][8] = bit;
      else modules[size - 15 + i][8] = bit;

      // Horizontal
      if (i < 8) modules[8][size - 1 - i] = bit;
      else if (i < 9) modules[8][15 - i] = bit;
      else modules[8][14 - i] = bit;
    }
  }

  function computePenalty(modules) {
    const size = modules.length;
    let penalty = 0;

    // Rule 1: 5+ consecutive same color in rows and cols
    for (let r = 0; r < size; r++) {
      let runColor = modules[r][0];
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (modules[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = modules[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }

    for (let c = 0; c < size; c++) {
      let runColor = modules[0][c];
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (modules[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = modules[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const col = modules[r][c];
        if (
          modules[r][c + 1] === col &&
          modules[r + 1][c] === col &&
          modules[r + 1][c + 1] === col
        ) {
          penalty += 3;
        }
      }
    }

    // Rule 3: 1:1:3:1:1 finder-like patterns with 4 light modules
    function countPattern(line) {
      let hits = 0;
      const p1 = [true, false, true, true, true, false, true, false, false, false, false];
      const p2 = [false, false, false, false, true, false, true, true, true, false, true];
      for (let i = 0; i <= line.length - 11; i++) {
        let m1 = true;
        let m2 = true;
        for (let k = 0; k < 11; k++) {
          if (line[i + k] !== p1[k]) m1 = false;
          if (line[i + k] !== p2[k]) m2 = false;
        }
        if (m1 || m2) hits++;
      }
      return hits;
    }

    for (let r = 0; r < size; r++) {
      penalty += countPattern(modules[r]) * 40;
    }
    for (let c = 0; c < size; c++) {
      const col = [];
      for (let r = 0; r < size; r++) col.push(modules[r][c]);
      penalty += countPattern(col) * 40;
    }

    // Rule 4: dark ratio
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) darkCount++;
      }
    }
    const percent = (darkCount * 100) / (size * size);
    const k = Math.floor(Math.abs(percent - 50) / 5);
    penalty += k * 10;

    return penalty;
  }

  function generateMatrix(text) {
    const bytes = encodeUtf8(String(text || ""));
    const versionInfo = selectVersion(bytes.length);
    const codewords = buildCodewords(bytes, versionInfo);
    const base = createMatrix(versionInfo.version);
    placeData(base, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestModules = null;

    for (let mask = 0; mask < 8; mask++) {
      const candidate = applyMask(base.modules, base.isFunction, mask);
      drawFormatInfo(candidate, mask);
      const score = computePenalty(candidate);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestModules = candidate;
      }
    }

    return bestModules;
  }

  function renderToSvg(text, sizePx) {
    const matrix = generateMatrix(text);
    const n = matrix.length;
    const quiet = 4;
    const total = n + quiet * 2;
    const px = sizePx || 280;

    let pathD = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (matrix[r][c]) {
          pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }

    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Kod">` +
      `<rect width="${total}" height="${total}" fill="#ffffff"/>` +
      `<path d="${pathD}" fill="#000000"/>` +
      `</svg>`
    );
  }

  const api = { generateMatrix, renderToSvg };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.SimpleQR = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
