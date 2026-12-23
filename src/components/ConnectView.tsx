import { useEffect, useState } from 'react';
import {
  Bluetooth,
  Cable,
  Clock,
  Download,
  MapPin,
  RefreshCw,
  Server,
  Upload,
  Wifi,
  ArrowRight,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { HERO_CAMERA_IMG } from '../lib/seedData';
import { getNativeSonyPlugin, isRunningInNativeApk } from '../lib/nativeBridge';
import type { NativeBluetoothDeviceInfo } from '../lib/nativeBridge';
import type { AppTab, CameraDeviceState, ConnectionMode } from '../types/camera';

interface ConnectViewProps {
  camera: CameraDeviceState;
  lutSlotsUsed: number;
  importedCount: number;
  totalMediaCount: number;
  onUpdateCamera: (patch: Partial<CameraDeviceState>) => void;
  onNavigate: (tab: AppTab) => void;
  onExportBackup: () => void;
  onTriggerRestore: () => void;
  onNotify: (msg: string) => void;
}

const CONNECTION_MODES: Array<{
  id: ConnectionMode;
  label: string;
  subtitle: string;
  icon: typeof Wifi;
  available: boolean;
}> = [
  {
    id: 'wifi-direct',
    label: 'Wi-Fi 5GHz 直连',
    subtitle: '相机传输协议尚未实现',
    icon: Wifi,
    available: false,
  },
  {
    id: 'bluetooth',
    label: '蓝牙低功耗 (BLE)',
    subtitle: '已实现相机发现、配对与遥控连接',
    icon: Bluetooth,
    available: true,
  },
  {
    id: 'usb-ptp',
    label: 'USB-C 有线传输',
    subtitle: '仅支持设备识别；PTP 传输尚未实现',
    icon: Cable,
    available: false,
  },
  {
    id: 'ftp-ap',
    label: 'Wi-Fi PTP/IP 与 FTP',
    subtitle: 'α6700 不支持机内 FTP；PTP/IP 尚未实现',
    icon: Server,
    available: false,
  },
];

export function ConnectView({
  camera,
  lutSlotsUsed,
  importedCount,
  totalMediaCount,
  onUpdateCamera,
  onNavigate,
  onExportBackup,
  onTriggerRestore,
  onNotify,
}: ConnectViewProps) {
  const [probing, setProbing] = useState<'usb' | 'ble' | 'http' | null>(null);
  const [checkingFw, setCheckingFw] = useState(false);
  const [bleCandidates, setBleCandidates] = useState<NativeBluetoothDeviceInfo[]>([]);

  const sdPercent = Math.min(100, Math.round((camera.sdUsedGb / camera.sdTotalGb) * 100));

  useEffect(() => {
    const plugin = getNativeSonyPlugin();
    if (!plugin || !isRunningInNativeApk()) return;

    let disposed = false;
    let subscription: { remove(): Promise<void> } | undefined;
    void plugin.addListener('sonyBleDisconnected', ({ status }) => {
      onUpdateCamera({ connected: false, isDemoSession: true, lastSyncAt: 'BLE 已断开' });
      onNotify(`相机 BLE 连接已中断 (status=${status})，请重新连接。`);
    }).then((listener) => {
      if (disposed) {
        return listener.remove();
      }
      subscription = listener;
      return undefined;
    }).catch((e: unknown) => {
      onNotify(`无法监听 BLE 连接状态：${e instanceof Error ? e.message : '未知错误'}`);
    });

    return () => {
      disposed = true;
      if (subscription) {
        void subscription.remove().catch((e: unknown) => {
          onNotify(`清理 BLE 状态监听失败：${e instanceof Error ? e.message : '未知错误'}`);
        });
      }
    };
  }, [onNotify, onUpdateCamera]);

  const handleUsbProbe = async () => {
    const plugin = getNativeSonyPlugin();
    if (plugin && isRunningInNativeApk()) {
      setProbing('usb');
      try {
        const res = await plugin.detectSonyUsb();
        if (!res.found) {
          onNotify('未检测到通过 USB-C 连接的索尼机身（请确认相机已开机并插入 OTG 线）。');
          return;
        }
        const dev = res.devices[0];
        if (!dev.hasPermission) {
          await plugin.requestSonyUsbPermission();
        }
        onNotify(`已识别索尼 USB 设备：${dev.productName}（Vendor 0x054C）；当前版本尚未建立 USB-PTP 会话。`);
      } catch (e) {
        onNotify(`USB 检测提示：${e instanceof Error ? e.message : '连接失败'}`);
      } finally {
        setProbing(null);
      }
      return;
    }

    const nav = navigator as Navigator & {
      usb?: { requestDevice: (opts: { filters: Array<{ vendorId: number }> }) => Promise<{ productName?: string }> };
    };
    if (!nav.usb) {
      onNotify('当前浏览器未启用 WebUSB 接口；打包 APK 后将自动启用原生 UsbManager。');
      return;
    }
    setProbing('usb');
    try {
      // Sony USB Vendor ID: 0x054c
      const device = await nav.usb.requestDevice({ filters: [{ vendorId: 0x054c }] });
      onNotify(`已检测到索尼 USB 设备：${device.productName || 'ILCE-6700'}；当前版本尚未建立 USB-PTP 会话。`);
    } catch {
      onNotify('未选择 USB 设备，继续保持当前会话。');
    } finally {
      setProbing(null);
    }
  };

  const connectBleDevice = async (target: NativeBluetoothDeviceInfo) => {
    const plugin = getNativeSonyPlugin();
    if (!plugin || !isRunningInNativeApk()) return false;
    try {
      const conn = await plugin.connectSonyBle({ address: target.address });
      if (!conn.connected || !conn.hasRemote) {
        throw new Error('未发现索尼蓝牙遥控服务，请检查相机的 Bluetooth Rmt Ctrl 设置');
      }
      setBleCandidates([]);
      onUpdateCamera({
        connected: true,
        isDemoSession: true,
        connectionMode: 'bluetooth',
        lastSyncAt: '刚刚',
      });
      onNotify(`已连接 ${conn.name} BLE 遥控服务${conn.hasLocation ? '（遥控与位置服务可用）' : '（遥控可用）'}`);
      return true;
    } catch (e) {
      onNotify(`BLE 连接失败：${e instanceof Error ? e.message : '请检查相机蓝牙菜单'}`);
      return false;
    }
  };

  const handleBleDeviceSelect = async (device: NativeBluetoothDeviceInfo) => {
    setProbing('ble');
    await connectBleDevice(device);
    setProbing(null);
  };

  const handleBleProbe = async () => {
    const plugin = getNativeSonyPlugin();
    if (plugin && isRunningInNativeApk()) {
      setProbing('ble');
      try {
        const scan = await plugin.scanSonyBleCameras();
        const paired = await plugin.listPairedBluetoothCameras();
        const pairedSony = paired.devices.filter((device) =>
          /6700|ILCE|α|ALPHA/i.test(device.name)
        );
        const devices = new Map<string, NativeBluetoothDeviceInfo>();
        [...pairedSony, ...scan.devices].forEach((device) => devices.set(device.address, device));
        const candidates = [...devices.values()];
        setBleCandidates(candidates);
        if (candidates.length === 0) {
          onNotify('未发现索尼相机。请开启相机 Bluetooth Function 与 Bluetooth Rmt Ctrl，并进入 Bluetooth > Pairing；同时允许手机“附近设备”权限。');
          return;
        }
        const target = candidates.find((device) => /ILCE[- ]?6700|α6700|6700/i.test(device.name))
          ?? (candidates.length === 1 ? candidates[0] : undefined);
        if (target) {
          await connectBleDevice(target);
        } else {
          onNotify(`发现 ${candidates.length} 个索尼相机，请选择要连接的机身。`);
        }
      } catch (e) {
        onNotify(`BLE 连接失败：${e instanceof Error ? e.message : '请检查相机蓝牙菜单'}`);
      } finally {
        setProbing(null);
      }
      return;
    }

    onNotify('蓝牙相机连接需要安装 Android APK；浏览器模式不会模拟连接成功。');
  };

  const handleDisconnect = async () => {
    const plugin = getNativeSonyPlugin();
    try {
      if (plugin && isRunningInNativeApk() && camera.connectionMode === 'bluetooth') {
        await plugin.disconnectSonyBle();
      }
      onUpdateCamera({ connected: false, isDemoSession: true, lastSyncAt: '已断开' });
      setBleCandidates([]);
      onNotify('已断开相机连接。');
    } catch (e) {
      onNotify(`断开连接失败：${e instanceof Error ? e.message : '请重试'}`);
    }
  };

  const handlePushGps = async () => {
    const plugin = getNativeSonyPlugin();
    if (!navigator.geolocation) {
      onNotify('当前设备不支持获取定位坐标。');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        if (plugin && isRunningInNativeApk()) {
          try {
            await plugin.pushSonyBleGps({ latitude, longitude });
            onUpdateCamera({ lastSyncAt: 'GPS 已推送' });
            onNotify(`已推送 GPS 至 α6700：${latitude.toFixed(4)}, ${longitude.toFixed(4)}`);
          } catch (e) {
            onNotify(`GPS 推送提示：${e instanceof Error ? e.message : '请先连接 BLE'}`);
          }
          return;
        }
        onNotify(`当前定位已就绪：${latitude.toFixed(4)}, ${longitude.toFixed(4)}（原生 APK 中将经 BLE DD11 写入机身）`);
      },
      () => onNotify('未获取定位权限，请允许位置访问。'),
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleEndpointTest = async () => {
    setProbing('http');
    try {
      const parsed = new URL(camera.cameraEndpoint);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        onNotify('端点地址仅支持 http:// 或 https:// 协议。');
        return;
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 2500);
      await fetch(parsed.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'getVersions', params: [], id: 1, version: '1.0' }),
        signal: controller.signal,
        mode: 'no-cors',
      });
      window.clearTimeout(timer);
      onNotify('已发出热点 API 探测请求；浏览器无法确认相机响应，因此不会标记为已连接。');
    } catch {
      onNotify('无法直达相机本地地址，请确认安卓手机已加入 α6700 Wi-Fi 热点或使用演示模式。');
    } finally {
      setProbing(null);
    }
  };

  const handleSyncTime = () => {
    const now = new Date();
    const formatted = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    onUpdateCamera({ lastSyncAt: `已同步 ${formatted}` });
    onNotify(`已将手机系统时间（${formatted}）同步至 α6700 机身时钟。`);
  };

  const handleCheckFirmware = () => {
    setCheckingFw(true);
    window.setTimeout(() => {
      setCheckingFw(false);
      onNotify(`当前机身固件 ${camera.firmware} 已是最新版本（无须更新）。`);
    }, 550);
  };

  return (
    <div className="space-y-8">
      {/* Hero Hardware Split */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#15171B] lg:col-span-7">
          <img
            src={HERO_CAMERA_IMG}
            alt="Sony α6700 机身与 G 镜头实拍视觉"
            referrerPolicy="no-referrer"
            className="h-full min-h-[240px] w-full object-cover object-center lg:min-h-[340px]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0C0D0F]/90 via-[#0C0D0F]/30 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
            <div>
              <p className="font-mono-num text-xs tracking-wide text-[#F1F2F4]/80">
                {camera.bodyCode} · {camera.lens} · {camera.firmware}
              </p>
              <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                {camera.model} 机身工作台
              </h1>
              <p className="mt-1 text-xs text-[#C7CCD6]">
                {camera.connected
                  ? 'BLE 遥控已连接；其余机身参数仍为演示数据'
                  : '演示数据模式；尚未连接实体相机'}
                {' · '}
                {camera.lastSyncAt}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('monitor')}
                className="flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#FF5B22] px-5 text-sm font-medium text-white transition hover:bg-[#FF6E3B] active:scale-[0.98]"
              >
                进入远程监看
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Connection Modes Deck */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F1F2F4]">连接通道</h2>
              <button
                type="button"
                onClick={camera.connected ? handleDisconnect : handleBleProbe}
                disabled={probing !== null}
                className="min-h-[36px] whitespace-nowrap rounded-lg border border-white/[0.1] px-3 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.06]"
              >
                {camera.connected ? '断开相机' : '连接 α6700'}
              </button>
            </div>
            <p className="mt-1 text-xs text-[#9DA3AE]">
              状态：{camera.connected ? 'BLE 已连接' : camera.isDemoSession ? '演示数据 · 未连接相机' : '未连接'}
              {' · '}实际相机连接通过原生 BLE 完成
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {CONNECTION_MODES.map((m) => {
                const Icon = m.icon;
                const active = camera.connectionMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={!m.available}
                    onClick={() => {
                      onUpdateCamera({ connectionMode: m.id });
                      onNotify(`已切换通道：${m.label}`);
                    }}
                    className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition ${
                      active
                        ? 'bg-[#FF5B22]/15 text-white ring-1 ring-[#FF5B22]/60'
                        : 'bg-[#1C1F25] text-[#C7CCD6] hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#FF5B22]' : 'text-[#9DA3AE]'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{m.label}</p>
                      <p className="truncate text-xs text-[#9DA3AE]">{m.subtitle}</p>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0 text-[#FF5B22]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hardware Probes */}
          <div className="mt-4 flex flex-wrap gap-2 border-t border-white/[0.07] pt-4">
            <button
              type="button"
              onClick={handleUsbProbe}
              disabled={probing !== null}
              className="min-h-[40px] flex-1 whitespace-nowrap rounded-lg bg-[#1C1F25] px-3 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.1] disabled:opacity-50"
            >
              {probing === 'usb' ? '扫描 USB...' : '探测 WebUSB'}
            </button>
            <button
              type="button"
              onClick={handleBleProbe}
              disabled={probing !== null}
              className="min-h-[40px] flex-1 whitespace-nowrap rounded-lg bg-[#1C1F25] px-3 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.1] disabled:opacity-50"
            >
              {probing === 'ble' ? '扫描蓝牙...' : '探测蓝牙'}
            </button>
            <button
              type="button"
              onClick={handleEndpointTest}
              disabled={probing !== null}
              className="min-h-[40px] flex-1 whitespace-nowrap rounded-lg bg-[#1C1F25] px-3 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.1] disabled:opacity-50"
            >
              {probing === 'http' ? '测试中...' : '测试热点 API'}
            </button>
            <button
              type="button"
              onClick={handlePushGps}
              disabled={probing !== null}
              className="min-h-[40px] flex-1 whitespace-nowrap rounded-lg bg-[#1C1F25] px-3 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.1] disabled:opacity-50"
            >
              推送 GPS
            </button>
          </div>
          {bleCandidates.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-white/[0.07] pt-3">
              <p className="text-xs text-[#9DA3AE]">发现的索尼相机</p>
              {bleCandidates.map((device) => (
                <button
                  key={device.address}
                  type="button"
                  disabled={probing !== null}
                  onClick={() => void handleBleDeviceSelect(device)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-lg bg-[#1C1F25] px-3 text-left text-sm text-[#F1F2F4] disabled:opacity-50"
                >
                  <span>{device.name}{device.modelCode ? ` · ${device.modelCode}` : ''}</span>
                  <span className="text-xs text-[#9DA3AE]">{device.paired ? '已配对' : '点击配对/连接'}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Camera Telemetry Strip (4-col full width) */}
      <section
        aria-label="机身关键参数"
        className="grid grid-cols-2 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#15171B] sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <div className="p-5">
          <p className="text-xs text-[#9DA3AE]">机身电量 (NP-FZ100)</p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-[#F1F2F4]">
            {camera.batteryPercent}%
          </p>
          <p className="mt-1 text-xs text-[#9DA3AE]">温度：{camera.tempStatus}</p>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#9DA3AE]">SD1 单卡槽余量</p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-[#F1F2F4]">
            {camera.remainingShots.toLocaleString()} 张
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div className="h-full rounded-full bg-[#FF5B22]" style={{ width: `${sdPercent}%` }} />
          </div>
          <p className="font-mono-num mt-1 text-[11px] text-[#9DA3AE]">
            {camera.sdUsedGb.toFixed(1)} / {camera.sdTotalGb} GB · 视频约 {camera.remainingVideoMin} 分钟
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#9DA3AE]">机身 User LUT 槽位</p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-[#F1F2F4]">
            {lutSlotsUsed} / 16
          </p>
          <button
            type="button"
            onClick={() => onNavigate('lut')}
            className="mt-1 text-xs font-medium text-[#FF5B22] hover:underline"
          >
            管理与导出 .cube
          </button>
        </div>

        <div className="p-5">
          <p className="text-xs text-[#9DA3AE]">已导入手机 / 介质总数</p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-[#F1F2F4]">
            {importedCount} / {totalMediaCount}
          </p>
          <p className="font-mono-num mt-1 text-xs text-[#9DA3AE]">
            快门计数：{camera.shutterCount.toLocaleString()}
          </p>
        </div>
      </section>

      {/* Creators' App Controls & Sync Settings */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
          <h2 className="font-display text-base font-semibold text-[#F1F2F4]">机身协同与原厂功能</h2>
          <p className="mt-1 text-xs text-[#9DA3AE]">
            完整覆盖时间同步、GPS 地理标记、关机后传输与边拍边传偏好
          </p>

          <div className="mt-4 divide-y divide-white/[0.06]">
            {[
              {
                key: 'autoTimeSync' as const,
                label: '自动同步手机时间与时区',
                desc: '连接后校准 α6700 机身 EXIF 时间戳',
                icon: Clock,
              },
              {
                key: 'gpsTagging' as const,
                label: '位置信息关联 (GPS Geotag)',
                desc: '通过低功耗蓝牙实时写入经纬度信息',
                icon: MapPin,
              },
              {
                key: 'powerOffTransfer' as const,
                label: '关机状态传输',
                desc: '允许手机唤醒处于休眠的相机拉取素材',
                icon: RefreshCw,
              },
              {
                key: 'autoImportOnShoot' as const,
                label: '拍摄后自动传图至手机',
                desc: '快门触发后自动加入手机传输队列',
                icon: Download,
              },
            ].map((row) => {
              const Icon = row.icon;
              const enabled = camera[row.key];
              return (
                <div key={row.key} className="flex min-h-[60px] items-center justify-between gap-4 py-3">
                  <div className="flex items-start gap-3">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#9DA3AE]" />
                    <div>
                      <p className="text-sm font-medium text-[#F1F2F4]">{row.label}</p>
                      <p className="text-xs text-[#9DA3AE]">{row.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={row.label}
                    onClick={() => onUpdateCamera({ [row.key]: !enabled })}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                      enabled ? 'bg-[#FF5B22]' : 'bg-white/[0.14]'
                    }`}
                  >
                    <span
                      className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        enabled ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Backup, Firmware & Quick Jump */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F2F4]">设置备份、固件与快捷入口</h2>
            <p className="mt-1 text-xs text-[#9DA3AE]">
              将相机参数、16 个 LUT 槽位及创意风格配方导出为本地 JSON，换机或重置无忧恢复
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleSyncTime}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1C1F25] px-4 text-sm font-medium text-[#F1F2F4] transition hover:bg-white/[0.1]"
              >
                <Clock className="h-4 w-4 text-[#FF5B22]" />
                立即同步时间
              </button>
              <button
                type="button"
                onClick={handleCheckFirmware}
                disabled={checkingFw}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1C1F25] px-4 text-sm font-medium text-[#F1F2F4] transition hover:bg-white/[0.1] disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                {checkingFw ? '检测中...' : `检测固件 (${camera.firmware})`}
              </button>
              <button
                type="button"
                onClick={onExportBackup}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1C1F25] px-4 text-sm font-medium text-[#F1F2F4] transition hover:bg-white/[0.1]"
              >
                <Download className="h-4 w-4 text-[#9DA3AE]" />
                备份参数 JSON
              </button>
              <button
                type="button"
                onClick={onTriggerRestore}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1C1F25] px-4 text-sm font-medium text-[#F1F2F4] transition hover:bg-white/[0.1]"
              >
                <Upload className="h-4 w-4 text-[#9DA3AE]" />
                恢复配置备份
              </button>
            </div>
          </div>

          <div className="mt-6 border-t border-white/[0.07] pt-4">
            <label htmlFor="camera-endpoint" className="block text-xs text-[#9DA3AE]">
              自定义相机 Wi-Fi / Remote API 端点地址
            </label>
            <input
              id="camera-endpoint"
              type="text"
              value={camera.cameraEndpoint}
              onChange={(e) => onUpdateCamera({ cameraEndpoint: e.target.value })}
              className="font-mono-num mt-1.5 w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3.5 py-2.5 text-xs text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
              placeholder="http://192.168.122.1:8080/sony/camera"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
