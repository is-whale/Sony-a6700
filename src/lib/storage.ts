import type {
  CameraDeviceState,
  CameraExposureState,
  CreativeLookRecipe,
  FtpConfig,
  LutItem,
  MediaItem,
  UserLutSlot,
} from '../types/camera';

const KEYS = {
  camera: 'alphalink6700_camera_v1',
  exposure: 'alphalink6700_exposure_v1',
  customLuts: 'alphalink6700_custom_luts_v1',
  lutSlots: 'alphalink6700_lut_slots_v1',
  mediaMeta: 'alphalink6700_media_meta_v1',
  creativeLooks: 'alphalink6700_creative_looks_v1',
  ftpConfig: 'alphalink6700_ftp_v1',
} as const;

export function safeLoad<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeSave<T>(key: string, value: T): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const storage = {
  loadCamera: (fallback: CameraDeviceState) => ({
    ...safeLoad(KEYS.camera, fallback),
    connected: false,
  }),
  saveCamera: (v: CameraDeviceState) => safeSave(KEYS.camera, v),

  loadExposure: (fallback: CameraExposureState) => safeLoad(KEYS.exposure, fallback),
  saveExposure: (v: CameraExposureState) => safeSave(KEYS.exposure, v),

  loadCustomLuts: () => safeLoad<LutItem[]>(KEYS.customLuts, []),
  saveCustomLuts: (v: LutItem[]) => safeSave(KEYS.customLuts, v),

  loadLutSlots: (fallback: UserLutSlot[]) => safeLoad(KEYS.lutSlots, fallback),
  saveLutSlots: (v: UserLutSlot[]) => safeSave(KEYS.lutSlots, v),

  loadMediaOverrides: () =>
    safeLoad<
      Record<
        string,
        Pick<MediaItem, 'rating' | 'flag' | 'importedToPhone' | 'appliedLutId'>
      >
    >(KEYS.mediaMeta, {}),
  saveMediaOverrides: (
    items: MediaItem[]
  ) => {
    const map: Record<
      string,
      Pick<MediaItem, 'rating' | 'flag' | 'importedToPhone' | 'appliedLutId'>
    > = {};
    for (const item of items) {
      if (!item.isUserUploaded) {
        map[item.id] = {
          rating: item.rating,
          flag: item.flag,
          importedToPhone: item.importedToPhone,
          appliedLutId: item.appliedLutId,
        };
      }
    }
    return safeSave(KEYS.mediaMeta, map);
  },

  loadCreativeLooks: (fallback: CreativeLookRecipe[]) => safeLoad(KEYS.creativeLooks, fallback),
  saveCreativeLooks: (v: CreativeLookRecipe[]) => safeSave(KEYS.creativeLooks, v),

  loadFtpConfig: (fallback: FtpConfig) => safeLoad(KEYS.ftpConfig, fallback),
  saveFtpConfig: (v: FtpConfig) => safeSave(KEYS.ftpConfig, v),

  clearAll: () => {
    if (typeof window === 'undefined') return;
    Object.values(KEYS).forEach((k) => window.localStorage.removeItem(k));
  },
};
