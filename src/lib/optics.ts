import type { CameraExif, FtpConfig } from '../types/camera';

export const SONY_A6700_CROP_FACTOR = 1.5;
export const SONY_A6700_COC_MM = 0.019; // Standard APS-C Circle of Confusion (mm)
export const SONY_A6700_LUT_PATH = '/PRIVATE/SONY/PRO/LUT/';

export interface DofInput {
  focalLengthMm: number;
  aperture: number;
  focusDistanceM: number;
  cropFactor?: number;
}

export interface DofResult {
  equivalentFocalMm: number;
  hyperfocalM: number;
  nearLimitM: number;
  farLimitM: number | null; // null means infinity
  totalDofM: number | null; // null means infinity
}

/** Standard optical depth-of-field calculation tailored for APS-C (Sony α6700) */
export function calculateDof(input: DofInput): DofResult {
  const f = Math.max(8, input.focalLengthMm);
  const n = Math.max(0.95, input.aperture);
  const sMm = Math.max(100, input.focusDistanceM * 1000);
  const crop = input.cropFactor ?? SONY_A6700_CROP_FACTOR;
  const coc = 0.03 / crop;

  const hMm = (f * f) / (n * coc) + f;
  const nearMm = (sMm * (hMm - f)) / (hMm + sMm - 2 * f);
  const farDenom = hMm - sMm;
  const farMm = farDenom <= 0 ? null : (sMm * (hMm - f)) / farDenom;

  return {
    equivalentFocalMm: Math.round(f * crop),
    hyperfocalM: hMm / 1000,
    nearLimitM: Math.max(0, nearMm / 1000),
    farLimitM: farMm === null ? null : farMm / 1000,
    totalDofM: farMm === null ? null : Math.max(0, (farMm - nearMm) / 1000),
  };
}

export interface TimelapseInput {
  intervalSec: number;
  clipDurationSec: number;
  fps: number;
  mbPerShot: number;
  freeStorageGb: number;
}

export interface TimelapseResult {
  totalShots: number;
  shootingDurationSec: number;
  estimatedStorageGb: number;
  maxPossibleShots: number;
  exceedsCard: boolean;
}

export function calculateTimelapse(input: TimelapseInput): TimelapseResult {
  const interval = Math.max(0.5, input.intervalSec);
  const clip = Math.max(1, input.clipDurationSec);
  const fps = Math.max(12, input.fps);
  const mbPerShot = Math.max(1, input.mbPerShot);
  const freeMb = Math.max(0, input.freeStorageGb * 1024);

  const totalShots = Math.ceil(clip * fps);
  const shootingDurationSec = Math.max(0, (totalShots - 1) * interval);
  const estimatedStorageGb = (totalShots * mbPerShot) / 1024;
  const maxPossibleShots = Math.floor(freeMb / mbPerShot);

  return {
    totalShots,
    shootingDurationSec,
    estimatedStorageGb,
    maxPossibleShots,
    exceedsCard: totalShots > maxPossibleShots,
  };
}

/** Format duration seconds into human-readable Chinese string */
export function formatDurationZh(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}小时 ${m}分 ${rem}秒`;
  if (m > 0) return `${m}分 ${rem}秒`;
  return `${rem}秒`;
}

/** Calculate shutter speed after applying an ND filter of N stops */
export function calculateNdShutterSec(baseShutterSec: number, ndStops: number): number {
  const safeBase = Math.max(1 / 32000, baseShutterSec);
  const stops = Math.max(0, ndStops);
  return safeBase * Math.pow(2, stops);
}

/** Format shutter speed seconds into camera display notation */
export function formatShutter(sec: number): string {
  if (sec >= 0.4) {
    if (sec >= 60) {
      const m = Math.floor(sec / 60);
      const s = Math.round(sec % 60);
      return s > 0 ? `${m}m ${s}s` : `${m}m`;
    }
    return sec >= 10 ? `${Math.round(sec)}"` : `${sec.toFixed(1)}"`;
  }
  const denom = Math.round(1 / Math.max(0.00001, sec));
  return `1/${denom}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatTimecode(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function buildExifCaption(exif: CameraExif): string {
  return `${exif.focalLengthMm}mm · ${exif.aperture} · ${exif.shutter} · ISO ${exif.iso}`;
}

export function buildSonyFtpSummary(config: FtpConfig): string {
  const host = config.host.trim() || '192.168.43.1';
  const dir = config.targetDir.startsWith('/') ? config.targetDir : `/${config.targetDir}`;
  return [
    `服务器名称: AlphaLink Android FTP`,
    `主机地址: ${host}`,
    `端口号: ${config.port}`,
    `目标目录: ${dir}`,
    `登录账号: ${config.username || 'sony'}`,
    `被动模式: ${config.passiveMode ? '开 (推荐)' : '关'}`,
    `自动传输: ${config.autoUploadJpeg ? '拍摄后自动传 JPEG' : '手动选图传输'}`,
    `相机路径: 菜单 > 网络 > 传输/远程 > FTP传输功能`,
  ].join('\n');
}

export function parseShutterToSec(shutterStr: string): number {
  const cleaned = shutterStr.trim().replace('"', '').replace('s', '');
  if (cleaned.includes('/')) {
    const [num, den] = cleaned.split('/').map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return num / den;
    }
  }
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) && val > 0 ? val : 1 / 250;
}

/** Return standard 180-degree shutter speed notation for cinema video shooting */
export function recommendedShutterForFps(fps: number, shutterAngleDeg = 180): string {
  const safeFps = Math.max(1, fps);
  const safeAngle = Math.max(1, Math.min(360, shutterAngleDeg));
  const denom = Math.round((safeFps * 360) / safeAngle);
  return `1/${denom}`;
}
