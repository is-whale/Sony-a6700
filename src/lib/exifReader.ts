import type { CameraExif } from '../types/camera';
import { formatShutter } from './optics';

/**
 * Pure TypeScript lightweight JPEG EXIF parser (no external dependencies).
 * Extracts Make, Model, FocalLength, FNumber, ExposureTime, ISO, DateTimeOriginal
 * directly from Sony α6700 / smartphone JPEG files on Android.
 */
function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i += 1) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number | null {
  if (offset + 8 > view.byteLength) return null;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  if (den === 0) return null;
  return num / den;
}

export function parseJpegExif(buffer: ArrayBuffer): Partial<CameraExif> {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
    return {};
  }

  let offset = 2;
  let exifStart = -1;

  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset, false);
    if (marker === 0xffe1) {
      const length = view.getUint16(offset + 2, false);
      if (length < 2) break;
      if (readAscii(view, offset + 4, 4) === 'Exif') {
        exifStart = offset + 10;
        break;
      }
      offset += 2 + length;
    } else if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) {
      break;
    } else {
      const length = view.getUint16(offset + 2, false);
      if (length < 2) break;
      offset += 2 + length;
    }
  }

  if (exifStart < 0 || exifStart + 8 > view.byteLength) {
    return {};
  }

  const byteOrder = view.getUint16(exifStart, false);
  const le = byteOrder === 0x4949;
  if (!le && byteOrder !== 0x4d4d) return {};
  if (view.getUint16(exifStart + 2, le) !== 0x002a) return {};

  const ifd0Offset = exifStart + view.getUint32(exifStart + 4, le);
  const result: Partial<CameraExif> = {};
  let make = '';
  let model = '';
  let exifIfdOffset = -1;

  const parseIfd = (dirOffset: number, isSubIfd: boolean) => {
    if (dirOffset + 2 > view.byteLength) return;
    const entries = view.getUint16(dirOffset, le);
    for (let i = 0; i < entries; i += 1) {
      const entry = dirOffset + 2 + i * 12;
      if (entry + 12 > view.byteLength) break;
      const tag = view.getUint16(entry, le);
      const count = view.getUint32(entry + 4, le);
      const rawOffset = count > 4 ? exifStart + view.getUint32(entry + 8, le) : entry + 8;
      if (rawOffset < 0 || rawOffset >= view.byteLength) continue;
      const valOffset = rawOffset;

      if (!isSubIfd) {
        if (tag === 0x010f) make = readAscii(view, valOffset, count);
        else if (tag === 0x0110) model = readAscii(view, valOffset, count);
        else if (tag === 0x8769) exifIfdOffset = exifStart + view.getUint32(entry + 8, le);
      } else {
        if (tag === 0x829a) {
          const sec = readRational(view, exifStart + view.getUint32(entry + 8, le), le);
          if (sec && sec > 0) result.shutter = formatShutter(sec);
        } else if (tag === 0x829d) {
          const fnum = readRational(view, exifStart + view.getUint32(entry + 8, le), le);
          if (fnum && fnum > 0) result.aperture = `F${fnum >= 10 ? fnum.toFixed(0) : fnum.toFixed(1)}`;
        } else if (tag === 0x8827) {
          const iso = view.getUint16(entry + 8, le);
          if (iso > 0) result.iso = String(iso);
        } else if (tag === 0x920a) {
          const fl = readRational(view, exifStart + view.getUint32(entry + 8, le), le);
          if (fl && fl > 0) result.focalLengthMm = Math.round(fl);
        } else if (tag === 0x9003) {
          const dt = readAscii(view, valOffset, count);
          if (dt.length >= 16) {
            result.capturedAt = dt.slice(0, 10).replace(/:/g, '-') + ' ' + dt.slice(11, 16);
          }
        } else if (tag === 0xa434) {
          const lens = readAscii(view, valOffset, count);
          if (lens) result.lens = lens;
        }
      }
    }
  };

  parseIfd(ifd0Offset, false);
  if (exifIfdOffset > 0) parseIfd(exifIfdOffset, true);

  const combinedModel = [make, model]
    .filter(Boolean)
    .join(' ')
    .replace(/\bSONY\s+SONY\b/i, 'SONY')
    .trim();
  if (combinedModel) result.camera = combinedModel;

  return result;
}
