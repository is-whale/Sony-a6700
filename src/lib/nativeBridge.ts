export interface NativeUsbDeviceInfo {
  vendorId: number;
  productId: number;
  productName: string;
  hasPermission?: boolean;
}

export interface NativeBluetoothDeviceInfo {
  name: string;
  address: string;
  paired?: boolean;
  modelCode?: string;
}

export interface AlphaLinkNativePlugin {
  detectSonyUsb(): Promise<{ found: boolean; devices: NativeUsbDeviceInfo[] }>;
  requestSonyUsbPermission(): Promise<{ granted?: boolean; requested?: boolean; productName: string }>;
  listPairedBluetoothCameras(): Promise<{ devices: NativeBluetoothDeviceInfo[] }>;
  scanSonyBleCameras(): Promise<{ devices: NativeBluetoothDeviceInfo[] }>;
  connectSonyBle(opts: { address: string }): Promise<{
    connected: boolean;
    hasRemote: boolean;
    hasLocation: boolean;
    name: string;
  }>;
  addListener(
    eventName: 'sonyBleDisconnected',
    listener: (event: { status: number }) => void
  ): Promise<{ remove(): Promise<void> }>;
  disconnectSonyBle(): Promise<{ disconnected: boolean }>;
  triggerSonyBleShutter(): Promise<{ triggered: boolean }>;
  triggerSonyBleRecord(): Promise<{ recording: boolean }>;
  pushSonyBleGps(opts: { latitude: number; longitude: number }): Promise<{
    sent: boolean;
    latitude: number;
    longitude: number;
  }>;
  pickSdCardLutFolder(): Promise<{ authorized: boolean; uri: string }>;
  saveImageToGallery(opts: { base64: string; filename: string; album?: string }): Promise<{ saved: boolean; uri?: string }>;
  writeLutToSdCard(opts: { filename: string; content: string }): Promise<{ saved: boolean; mode?: string; path?: string }>;
  getPlatformInfo(): Promise<{
    platform: 'android';
    version: string;
    bleConnected?: boolean;
    hasSdTree?: boolean;
  }>;
}

declare global {
  interface Window {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      registerPlugin?: <T>(pluginName: string) => T;
      Plugins?: {
        AlphaLinkSonyBridge?: AlphaLinkNativePlugin;
      };
    };
  }
}

export function isRunningInNativeApk(): boolean {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

let registeredSonyPlugin: AlphaLinkNativePlugin | null = null;

export function getNativeSonyPlugin(): AlphaLinkNativePlugin | null {
  const capacitor = window.Capacitor;
  const legacyPlugin = capacitor?.Plugins?.AlphaLinkSonyBridge;
  if (legacyPlugin) return legacyPlugin;
  if (!capacitor?.registerPlugin) return null;
  registeredSonyPlugin ??= capacitor.registerPlugin<AlphaLinkNativePlugin>('AlphaLinkSonyBridge');
  return registeredSonyPlugin;
}

/** Save a dataUrl image natively to Android MediaStore when inside APK, or trigger browser download otherwise */
export async function saveImageOutput(dataUrl: string, filename: string): Promise<'native' | 'web'> {
  const plugin = getNativeSonyPlugin();
  if (plugin && isRunningInNativeApk()) {
    await plugin.saveImageToGallery({
      base64: dataUrl,
      filename,
      album: 'AlphaLink6700',
    });
    return 'native';
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
  return 'web';
}

/** Write a .cube LUT directly into /PRIVATE/SONY/PRO/LUT/ via Android SAF/native bridge when inside APK */
export async function saveCubeLutOutput(
  content: string,
  filename: string
): Promise<'saf-sd' | 'app-storage' | 'web'> {
  const plugin = getNativeSonyPlugin();
  if (plugin && isRunningInNativeApk()) {
    const res = await plugin.writeLutToSdCard({ filename, content });
    return res.mode === 'saf-sd' ? 'saf-sd' : 'app-storage';
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return 'web';
}

/** Request Android SAF persistent permission for the camera SD card LUT folder */
export async function authorizeSdCardLutFolder(): Promise<{ authorized: boolean; uri?: string }> {
  const plugin = getNativeSonyPlugin();
  if (!plugin || !isRunningInNativeApk()) {
    return { authorized: false };
  }
  return plugin.pickSdCardLutFolder();
}

/** Trigger real Sony BLE shutter release when connected inside native APK */
export async function triggerNativeBleShutter(): Promise<boolean> {
  const plugin = getNativeSonyPlugin();
  if (!plugin || !isRunningInNativeApk()) return false;
  try {
    await plugin.triggerSonyBleShutter();
    return true;
  } catch {
    return false;
  }
}

/** Toggle real Sony BLE movie recording when connected inside native APK */
export async function triggerNativeBleRecord(): Promise<boolean | null> {
  const plugin = getNativeSonyPlugin();
  if (!plugin || !isRunningInNativeApk()) return null;
  try {
    const res = await plugin.triggerSonyBleRecord();
    return res.recording;
  } catch {
    return null;
  }
}
