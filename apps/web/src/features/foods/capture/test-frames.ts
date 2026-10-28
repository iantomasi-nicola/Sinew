import type { Frame } from "./decode";

/*
  Synthetic camera pictures for the tests: bars drawn by an EAN encoder written here from the published tables (so the
  decoder is checked against something other than itself), and a QR drawn from a module matrix. Test code only.
*/

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"] as const;
const R = L.map((code) => [...code].map((bit) => (bit === "0" ? "1" : "0")).join(""));
const G = R.map((code) => [...code].reverse().join(""));
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"] as const;

const digit = (text: string, at: number): number => Number(text.charAt(at));

/** The modules (1 = bar) of an EAN-13 or EAN-8, the check digit as given (it is not verified here). */
export function eanModules(code: string): string {
  if (code.length === 13) {
    const parity = PARITY[digit(code, 0)] ?? "";
    let left = "";
    for (let i = 0; i < 6; i++) left += (parity.charAt(i) === "L" ? L : G)[digit(code, i + 1)];
    let right = "";
    for (let i = 7; i < 13; i++) right += R[digit(code, i)];
    return `101${left}01010${right}101`;
  }
  let left = "";
  for (let i = 0; i < 4; i++) left += L[digit(code, i)];
  let right = "";
  for (let i = 4; i < 8; i++) right += R[digit(code, i)];
  return `101${left}01010${right}101`;
}

/** A white picture with the modules as black columns, a quiet zone around, scaled up. */
export function barsFrame(modules: string, scale = 3, height = 90, quiet = 12): Frame {
  const width = (modules.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let m = 0; m < modules.length; m++) {
    if (modules.charAt(m) !== "1") continue;
    for (let x = (m + quiet) * scale; x < (m + quiet + 1) * scale; x++) {
      for (let y = 10; y < height - 10; y++) {
        const p = (y * width + x) * 4;
        data[p] = data[p + 1] = data[p + 2] = 0;
      }
    }
  }
  return { data, width, height };
}

/** A square matrix of dark (true) and light (false) modules drawn with a quiet zone. */
export function matrixFrame(matrix: readonly (readonly boolean[])[], scale = 6, quiet = 4): Frame {
  const size = matrix.length + quiet * 2;
  const width = size * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  matrix.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (!dark) return;
      for (let y = (r + quiet) * scale; y < (r + quiet + 1) * scale; y++) {
        for (let x = (c + quiet) * scale; x < (c + quiet + 1) * scale; x++) {
          const p = (y * width + x) * 4;
          data[p] = data[p + 1] = data[p + 2] = 0;
        }
      }
    }),
  );
  return { data, width, height: width };
}

/** The same picture dimmed and with a deterministic grain, like a poor light. */
export function grainy(frame: Frame, amount = 40): Frame {
  const data = new Uint8ClampedArray(frame.data);
  let seed = 12345;
  for (let p = 0; p < data.length; p += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const noise = ((seed >> 8) % (amount * 2 + 1)) - amount;
    for (let k = 0; k < 3; k++) data[p + k] = Math.max(0, Math.min(255, Math.round((data[p + k] ?? 0) * 0.8 + 20 + noise)));
  }
  return { data, width: frame.width, height: frame.height };
}
