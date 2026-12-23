import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChannelView,
  applyLutToPixel,
  computeHistogram,
  computeVectorscope,
  computeWaveform,
  DEFAULT_GRADE_PARAMS,
  generateCubeLut,
  parseCubeLut,
  serializeCubeLut,
} from './cubeLut';

test('generateCubeLut + serializeCubeLut + parseCubeLut round-trip preserves structure', () => {
  const lut = generateCubeLut('Kodak Test 2383', 5, 'kodak-2383', DEFAULT_GRADE_PARAMS);
  assert.equal(lut.size, 5);
  assert.equal(lut.data.length, 5 * 5 * 5 * 3);

  const text = serializeCubeLut(lut);
  assert.match(text, /TITLE "Kodak Test 2383"/);
  assert.match(text, /LUT_3D_SIZE 5/);

  const reparsed = parseCubeLut(text);
  assert.equal(reparsed.title, 'Kodak Test 2383');
  assert.equal(reparsed.size, 5);
  assert.equal(reparsed.data.length, lut.data.length);
  assert.ok(Math.abs(reparsed.data[0] - lut.data[0]) < 1e-4);
  assert.ok(Math.abs(reparsed.data[reparsed.data.length - 1] - lut.data[lut.data.length - 1]) < 1e-4);
});

test('parseCubeLut rejects missing size, 1D LUT, and mismatched row count', () => {
  assert.throws(() => parseCubeLut('0.0 0.0 0.0\n'), /LUT_3D_SIZE/);
  assert.throws(() => parseCubeLut('LUT_1D_SIZE 32\n'), /1D LUT/);
  assert.throws(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n'), /不匹配/);
});

test('identity LUT leaves RGB values unchanged and mono-contrast desaturates to grey', () => {
  const identity = generateCubeLut('Identity', 5, 'none');
  const [r, g, b] = applyLutToPixel(0.25, 0.5, 0.75, identity, 1);
  assert.ok(Math.abs(r - 0.25) < 1e-3);
  assert.ok(Math.abs(g - 0.5) < 1e-3);
  assert.ok(Math.abs(b - 0.75) < 1e-3);

  const mono = generateCubeLut('Mono', 5, 'mono-contrast');
  const [mr, mg, mb] = applyLutToPixel(0.9, 0.2, 0.1, mono, 1);
  assert.ok(Math.abs(mr - mg) < 0.02);
  assert.ok(Math.abs(mg - mb) < 0.02);
});

test('applyLutToPixel respects intensity=0 bypass', () => {
  const strong = generateCubeLut('Teal', 5, 'teal-orange');
  const [r, g, b] = applyLutToPixel(0.4, 0.5, 0.6, strong, 0);
  assert.equal(r, 0.4);
  assert.equal(g, 0.5);
  assert.equal(b, 0.6);
});

test('computeHistogram returns valid bins summing sampled pixels', () => {
  // 8 pixels (32 bytes); stride is 16 bytes -> 2 sampled pixels
  const pixels = new Uint8ClampedArray([
    0, 0, 0, 255,
    10, 10, 10, 255,
    20, 20, 20, 255,
    30, 30, 30, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
    255, 255, 255, 255,
  ]);
  const hist = computeHistogram(pixels, 16);
  assert.equal(hist.r.length, 16);
  assert.equal(hist.luma[0], 1);
  assert.equal(hist.luma[15], 1);
  assert.equal(hist.maxBin, 1);
});

test('computeWaveform and computeVectorscope produce normalized scope projections', () => {
  const width = 4;
  const height = 4;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 220;
    pixels[i + 1] = 120;
    pixels[i + 2] = 60;
    pixels[i + 3] = 255;
  }
  const wf = computeWaveform(pixels, width, height, 8, 8);
  assert.equal(wf.luma.length, 64);
  assert.ok(wf.luma.some((v) => v > 0.9));

  const vs = computeVectorscope(pixels, 16);
  assert.equal(vs.grid.length, 256);
  assert.ok(vs.avgSaturation > 20);

  applyChannelView(pixels, 'blue-only');
  assert.equal(pixels[0], 0);
  assert.equal(pixels[2], 60);
});
