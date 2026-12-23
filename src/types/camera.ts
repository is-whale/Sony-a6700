export type AppTab = 'connect' | 'monitor' | 'gallery' | 'lut' | 'watermark' | 'tools';

export type ConnectionMode = 'wifi-direct' | 'bluetooth' | 'usb-ptp' | 'ftp-ap';

export type ShootMode = 'M' | 'A' | 'S' | 'P' | 'MOVIE' | 'S&Q';

export type FocusMode = 'AF-C' | 'AF-S' | 'DMF' | 'MF';

export type GridOverlay = 'off' | 'thirds' | 'golden' | 'diagonal' | 'cinema239';

export type FrameGuide = 'off' | '16:9' | '9:16' | '4:5' | '1:1' | '2.39:1';

export type PeakingColor = 'red' | 'yellow' | 'cyan';

export type MediaKind = 'RAW' | 'JPEG' | 'VIDEO';

export type CullFlag = 'none' | 'pick' | 'reject';

export interface CameraExif {
  camera: string;
  lens: string;
  focalLengthMm: number;
  aperture: string;
  shutter: string;
  iso: string;
  ev: string;
  whiteBalance: string;
  pictureProfile: string;
  resolution: string;
  fileSizeBytes: number;
  capturedAt: string;
  metering: string;
}

export interface MediaItem {
  id: string;
  filename: string;
  kind: MediaKind;
  src: string;
  thumbnailSrc: string;
  importedToPhone: boolean;
  isUserUploaded?: boolean;
  isCapturedShot?: boolean;
  rating: number;
  flag: CullFlag;
  appliedLutId?: string;
  durationSec?: number;
  exif: CameraExif;
}

export interface LutGradeParams {
  exposure: number; // -2.0 to +2.0 EV
  contrast: number; // -50 to +50
  highlights: number; // -50 to +50
  shadows: number; // -50 to +50
  temperature: number; // -50 (cool) to +50 (warm)
  tint: number; // -50 (green) to +50 (magenta)
  saturation: number; // -100 to +100
  fade: number; // 0 to 50
}

export interface CubeLutData {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Flattened RGB triplets of length size^3 * 3 in [0, 1] (R varies fastest per .cube spec) */
  data: Float32Array;
}

export type BuiltinLutPresetId =
  | 'none'
  | 'slog3-rec709'
  | 'kodak-2383'
  | 'teal-orange'
  | 'fuji-eterna'
  | 'tokyo-night'
  | 'mono-contrast'
  | 'portra-warm'
  | 'vintage-fade';

export interface LutItem {
  id: string;
  name: string;
  category: '还原' | '电影' | '胶片' | '人像' | '黑白' | '自定义';
  description: string;
  source: 'builtin' | 'imported' | 'generated';
  size: number;
  presetId?: BuiltinLutPresetId;
  gradeParams?: LutGradeParams;
  /** Stored .cube text for imported or generated custom LUTs (kept small via 17^3 or parsed original) */
  cubeText?: string;
  createdAt: string;
}

export interface UserLutSlot {
  slot: number; // 1 to 16 (Sony ILCE-6700 User LUT limit)
  lutId: string | null;
  customLabel?: string;
}

export interface CreativeLookRecipe {
  id: string;
  name: string;
  baseLook: 'ST' | 'PT' | 'NT' | 'VV' | 'VV2' | 'FL' | 'IN' | 'SH' | 'BW' | 'SE';
  contrast: number; // -9 to +9
  highlights: number; // -9 to +9
  shadows: number; // -9 to +9
  fade: number; // 0 to 9
  saturation: number; // -9 to +9
  sharpness: number; // 0 to 9
  clarity: number; // 0 to 9
  notes: string;
}

export interface CameraExposureState {
  mode: ShootMode;
  aperture: string;
  shutter: string;
  iso: string;
  ev: string;
  wb: string;
  focusMode: FocusMode;
  driveMode: '单拍' | '连拍 Hi+' | '2秒定时' | '10秒定时';
  pictureProfile: string;
  activeSlot: number; // 1..16
}

export interface CameraDeviceState {
  connected: boolean;
  isDemoSession: boolean;
  connectionMode: ConnectionMode;
  cameraEndpoint: string;
  model: string;
  bodyCode: string;
  lens: string;
  firmware: string;
  latestFirmware: string;
  batteryPercent: number;
  tempStatus: '正常' | '温热' | '高温提醒';
  sdCardLabel: string;
  sdUsedGb: number;
  sdTotalGb: number;
  remainingShots: number;
  remainingVideoMin: number;
  shutterCount: number;
  autoTimeSync: boolean;
  gpsTagging: boolean;
  powerOffTransfer: boolean;
  autoImportOnShoot: boolean;
  rawImportMode: 'RAW+JPEG' | '仅 JPEG' | '仅 RAW';
  lastSyncAt: string;
}

export interface TransferTask {
  id: string;
  label: string;
  kind: 'import' | 'lut-export' | 'backup' | 'frame-export';
  progress: number; // 0..100
  status: 'queued' | 'running' | 'done' | 'error';
  detail: string;
  createdAt: string;
}

export interface FtpConfig {
  host: string;
  port: number;
  username: string;
  targetDir: string;
  passiveMode: boolean;
  autoUploadJpeg: boolean;
}

export interface AppBackupPayload {
  version: 1;
  exportedAt: string;
  camera: Partial<CameraDeviceState>;
  exposure: CameraExposureState;
  lutSlots: UserLutSlot[];
  customLuts: LutItem[];
  creativeLooks: CreativeLookRecipe[];
  ftpConfig: FtpConfig;
}
