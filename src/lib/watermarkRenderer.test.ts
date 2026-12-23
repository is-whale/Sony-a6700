import test from 'node:test';
import assert from 'node:assert/strict';
import { formatExifRow, formatQuartzDate, WATERMARK_TEMPLATES, type WatermarkConfig } from './watermarkRenderer';

const baseConfig: WatermarkConfig = {
  template: 'single-line',
  cameraText: 'SONY α6700',
  lensText: 'E 16-55mm F2.8 G',
  focalText: '35mm',
  apertureText: 'F2.8',
  shutterText: '1/250',
  isoText: 'ISO 400',
  dateText: '2026-12-23 19:42',
  locationText: 'Tokyo',
  authorText: '@AlphaLink',
  filmStockText: 'KODAK 2383',
  showBrandMark: true,
  showDateStamp: true,
  showLightLeak: false,
  showShadow: true,
  accent: 'alpha-orange',
  paddingScale: 1,
  cornerRadius: 8,
  maxOutputEdge: 2400,
};

test('WATERMARK_TEMPLATES includes all 8 styles across 一行水印 / 光影水印 / Dazz 胶片 / 典藏画框', () => {
  assert.equal(WATERMARK_TEMPLATES.length, 8);
  const ids = new Set(WATERMARK_TEMPLATES.map((t) => t.id));
  assert.ok(ids.has('single-line'));
  assert.ok(ids.has('frosted-glass'));
  assert.ok(ids.has('dazz-polaroid'));
  assert.ok(ids.has('dazz-filmstrip'));
});

test('formatQuartzDate formats ISO dates as classic Dazz orange quartz stamp', () => {
  assert.equal(formatQuartzDate('2026-12-23 19:42'), "'26 12 23");
  assert.equal(formatQuartzDate('2025/04/09'), "'25 04 09");
});

test('formatExifRow concatenates non-empty exposure parameters cleanly', () => {
  assert.equal(formatExifRow(baseConfig), '35mm  F2.8  1/250  ISO 400');
  assert.equal(formatExifRow({ ...baseConfig, isoText: '' }), '35mm  F2.8  1/250');
});
