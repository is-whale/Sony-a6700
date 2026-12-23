import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExifCaption,
  calculateDof,
  calculateNdShutterSec,
  calculateTimelapse,
  formatDurationZh,
  formatFileSize,
  formatShutter,
  parseShutterToSec,
  recommendedShutterForFps,
} from './optics';

test('calculateDof computes APS-C 1.5x equivalent focal length and finite DOF', () => {
  const res = calculateDof({
    focalLengthMm: 35,
    aperture: 2.8,
    focusDistanceM: 3,
  });
  assert.equal(res.equivalentFocalMm, 53);
  assert.ok(res.nearLimitM < 3);
  assert.ok(res.farLimitM !== null && res.farLimitM > 3);
  assert.ok(res.totalDofM !== null && res.totalDofM > 0);
  assert.ok(res.hyperfocalM > 10);
});

test('calculateDof reports infinity far limit past hyperfocal distance', () => {
  const res = calculateDof({
    focalLengthMm: 16,
    aperture: 11,
    focusDistanceM: 20,
  });
  assert.equal(res.farLimitM, null);
  assert.equal(res.totalDofM, null);
});

test('calculateTimelapse calculates frame count, duration, and storage', () => {
  const res = calculateTimelapse({
    intervalSec: 3,
    clipDurationSec: 10,
    fps: 30,
    mbPerShot: 25,
    freeStorageGb: 10,
  });
  assert.equal(res.totalShots, 300);
  assert.equal(res.shootingDurationSec, 299 * 3);
  assert.ok(Math.abs(res.estimatedStorageGb - (300 * 25) / 1024) < 1e-4);
  assert.equal(res.exceedsCard, false);
});

test('calculateNdShutterSec multiplies shutter speed by 2^stops', () => {
  const nd10 = calculateNdShutterSec(1 / 250, 10);
  assert.ok(Math.abs(nd10 - 1024 / 250) < 1e-4);
  assert.equal(formatShutter(nd10), '4.1"');
  assert.equal(formatShutter(1 / 250), '1/250');
  assert.equal(parseShutterToSec('1/125'), 1 / 125);
  assert.equal(recommendedShutterForFps(24, 180), '1/48');
  assert.equal(recommendedShutterForFps(60, 180), '1/120');
});

test('formatting helpers return readable Chinese/camera strings', () => {
  assert.equal(formatDurationZh(3665), '1小时 1分 5秒');
  assert.equal(formatFileSize(56410200), '53.8 MB');
  assert.equal(
    buildExifCaption({
      camera: 'SONY ILCE-6700',
      lens: 'E 16-55mm F2.8 G',
      focalLengthMm: 35,
      aperture: 'F2.8',
      shutter: '1/250',
      iso: '400',
      ev: '0.0',
      whiteBalance: '5600K',
      pictureProfile: 'PP8',
      resolution: '6192 × 4128',
      fileSizeBytes: 1000,
      capturedAt: '2026',
      metering: '多重测光',
    }),
    '35mm · F2.8 · 1/250 · ISO 400'
  );
});
