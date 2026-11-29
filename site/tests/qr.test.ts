// The sign-up QR code (src/lib/qr.ts; owner, 2026-11-29). Pins the encoder to
// an independent one: each fixed value below is the SHA-256 of the module grid
// that segno 1.6.6 (Python, BSD) draws for the same text, level Q, byte mode
// and mask, one text per version that fills it exactly, every mask covered.
// Then checks what a phone's camera relies on: the finder, timing and format
// patterns, and that the SVG path draws exactly the dark modules.
// Needs no build. Run from site/: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { QR_MAX_VERSION, QR_QUIET_ZONE, qrCode, qrPath, type QrCode } from "../src/lib/qr.ts";

const grid = (c: QrCode) => c.dark.map((row) => row.map((d) => (d ? "1" : "0")).join("")).join("\n");
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

const BASE = "https://my.example.org/es/" + "volunteer-shifts/".repeat(10);
const PINNED: Array<[length: number, version: number, mask: number, sha256: string]> = [
  [11, 1, 0, "1ed0d5729a9523076fc7166ae7afa5501761b5ab42be81784f1e3762ea9d2bfa"],
  [20, 2, 1, "bc2079d025f388d5fb9c55ab870efd0bd57b66c614459948cbb86a2856b13e4f"],
  [32, 3, 2, "07d478a21780bf29d822c0e372b68c199385bf4ac0fb4a1f882987cffdcfba29"],
  [60, 5, 3, "576d1eebb99e2a0e32536358017c8f79542a64d4bb43facd5805ce4cd92bd8fd"],
  [86, 7, 4, "368f7456d0b6220703d041b43351c958cb3f0ebcfbb6be0c5d9953ac83c1b345"],
  [108, 8, 5, "c1fc946324bae5233f14cb480853ba44b94c455fa9d517fb1043b2c9f576baff"],
  [130, 9, 6, "f8e43bbe004cb7e78777fcbd765c3b184c851e3cc7f0e9d0934a2917236655fd"],
  [151, 10, 7, "7962846f3b28f47a42520103d8ba2927a76fa526569eebbc00b44c35fbeb1e5e"],
];

test("matches an independent encoder (segno) for every mask, versions 1 to 10, version blocks included", () => {
  for (const [length, version, mask, expected] of PINNED) {
    const code = qrCode(BASE.slice(0, length), mask);
    assert.equal(code.version, version, `${length} bytes`);
    assert.equal(code.size, version * 4 + 17);
    assert.equal(sha(grid(code)), expected, `version ${version}, mask ${mask}`);
  }
});

test("picks the smallest version that holds the text, and the same code every build", () => {
  assert.equal(qrCode("https://my.example.org/").version, 3);
  assert.equal(qrCode("https://my.example.org/es/").version, 3);
  assert.equal(qrCode(BASE.slice(0, 11)).version, 1);
  assert.equal(qrCode(BASE.slice(0, 12)).version, 2);
  const a = qrCode("https://my.example.org/");
  assert.ok(Number.isInteger(a.mask) && a.mask >= 0 && a.mask <= 7);
  assert.equal(grid(qrCode("https://my.example.org/")), grid(a));
});

test("finder, timing and format patterns are where a camera looks for them, and say level Q", () => {
  for (const text of ["https://my.example.org/", "https://my.example.org/es/", BASE.slice(0, 100)]) {
    const { size, dark, mask } = qrCode(text);
    const at = (x: number, y: number) => dark[y][x];
    for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      for (let dy = 0; dy < 7; dy++) {
        for (let dx = 0; dx < 7; dx++) {
          const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          assert.equal(at(ox + dx, oy + dy), ring !== 2, `${text}: finder at ${ox},${oy}`);
        }
      }
    }
    for (let i = 8; i < size - 8; i++) {
      assert.equal(at(i, 6), i % 2 === 0, "row timing");
      assert.equal(at(6, i), i % 2 === 0, "column timing");
    }
    assert.ok(at(8, size - 8), "the dark module");
    // Both copies of the format bits agree: level Q (11) and this mask.
    const first: boolean[] = [];
    for (let i = 0; i <= 5; i++) first.push(at(8, i));
    first.push(at(8, 7), at(8, 8), at(7, 8));
    for (let i = 9; i < 15; i++) first.push(at(14 - i, 8));
    const second: boolean[] = [];
    for (let i = 0; i < 8; i++) second.push(at(size - 1 - i, 8));
    for (let i = 8; i < 15; i++) second.push(at(8, size - 15 + i));
    assert.deepEqual(first, second, `${text}: format copies agree`);
    const bits = first.reduce((n, b, i) => n | (Number(b) << i), 0) ^ 0x5412;
    assert.equal(bits >>> 10, (0b11 << 3) | mask, `${text}: level Q and mask ${mask}`);
  }
});

test("the SVG path draws exactly the dark modules, inside the quiet zone", () => {
  const code = qrCode("https://my.example.org/es/");
  const drawn = Array.from({ length: code.size }, () => new Array<boolean>(code.size).fill(false));
  const path = qrPath(code);
  assert.match(path, /^(M\d+ \d+h\d+v1h-\d+z)+$/);
  for (const m of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
    const [x, y, w, back] = m.slice(1).map(Number);
    assert.equal(w, back);
    for (let i = 0; i < w; i++) {
      const cx = x - QR_QUIET_ZONE + i;
      const cy = y - QR_QUIET_ZONE;
      assert.ok(cx >= 0 && cx < code.size && cy >= 0 && cy < code.size, "inside the code");
      assert.equal(drawn[cy][cx], false, "drawn once");
      drawn[cy][cx] = true;
    }
  }
  assert.deepEqual(drawn, code.dark);
});

test("too long a text, or a mask outside 0 to 7, is a plain error", () => {
  assert.equal(qrCode(BASE.slice(0, 151)).version, QR_MAX_VERSION);
  assert.throws(() => qrCode(BASE + "x".repeat(10)), /too long for a QR code/);
  assert.throws(() => qrCode("https://my.example.org/", 8), /mask 8 must be 0 to 7/);
});
