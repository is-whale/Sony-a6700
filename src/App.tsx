import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Image as ImageIcon,
  Layers,
  Wifi,
  Wrench,
  ArrowDownUp,
  Download,
  Frame,
} from 'lucide-react';
import { ConnectView } from './components/ConnectView';
import { GalleryView } from './components/GalleryView';
import { LutLabView } from './components/LutLabView';
import { MonitorView } from './components/MonitorView';
import { ToolsView } from './components/ToolsView';
import { TransferDrawer } from './components/TransferDrawer';
import { WatermarkStudioView } from './components/WatermarkStudioView';
import { saveCubeLutOutput } from './lib/nativeBridge';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  DEFAULT_GRADE_PARAMS,
  generateCubeLut,
  parseCubeLut,
  serializeCubeLut,
} from './lib/cubeLut';
import { buildExifCaption } from './lib/optics';
import {
  BUILTIN_LUTS,
  INITIAL_CAMERA_STATE,
  INITIAL_CREATIVE_LOOKS,
  INITIAL_EXPOSURE_STATE,
  INITIAL_FTP_CONFIG,
  INITIAL_LUT_SLOTS,
  INITIAL_MEDIA_ITEMS,
} from './lib/seedData';
import { storage } from './lib/storage';
import type {
  AppBackupPayload,
  AppTab,
  CameraDeviceState,
  CameraExposureState,
  CreativeLookRecipe,
  CubeLutData,
  FtpConfig,
  LutItem,
  MediaItem,
  TransferTask,
  UserLutSlot,
} from './types/camera';

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Wifi }> = [
  { id: 'connect', label: '连接', icon: Wifi },
  { id: 'monitor', label: '监看', icon: Camera },
  { id: 'gallery', label: '图库', icon: ImageIcon },
  { id: 'lut', label: 'LUT', icon: Layers },
  { id: 'watermark', label: '水印', icon: Frame },
  { id: 'tools', label: '工具', icon: Wrench },
];

function nowTimeStr(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const lutCacheRef = useRef<Map<string, CubeLutData>>(new Map());

  const [tab, setTab] = useState<AppTab>('connect');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [camera, setCamera] = useState<CameraDeviceState>(() =>
    storage.loadCamera(INITIAL_CAMERA_STATE)
  );
  const [exposure, setExposure] = useState<CameraExposureState>(() =>
    storage.loadExposure(INITIAL_EXPOSURE_STATE)
  );
  const [customLuts, setCustomLuts] = useState<LutItem[]>(() => storage.loadCustomLuts());
  const [lutSlots, setLutSlots] = useState<UserLutSlot[]>(() =>
    storage.loadLutSlots(INITIAL_LUT_SLOTS)
  );
  const [creativeLooks, setCreativeLooks] = useState<CreativeLookRecipe[]>(() =>
    storage.loadCreativeLooks(INITIAL_CREATIVE_LOOKS)
  );
  const [ftpConfig, setFtpConfig] = useState<FtpConfig>(() =>
    storage.loadFtpConfig(INITIAL_FTP_CONFIG)
  );
  const [media, setMedia] = useState<MediaItem[]>(() => {
    const overrides = storage.loadMediaOverrides();
    return INITIAL_MEDIA_ITEMS.map((item) => {
      const ov = overrides[item.id];
      return ov ? { ...item, ...ov } : item;
    });
  });
  const [tasks, setTasks] = useState<TransferTask[]>([]);

  const allLuts = useMemo(() => [...customLuts, ...BUILTIN_LUTS], [customLuts]);

  // Persist user data locally for offline field usage on Android Wi-Fi Direct
  useEffect(() => {
    storage.saveCamera(camera);
  }, [camera]);

  useEffect(() => {
    storage.saveExposure(exposure);
  }, [exposure]);

  useEffect(() => {
    storage.saveCustomLuts(customLuts);
  }, [customLuts]);

  useEffect(() => {
    storage.saveLutSlots(lutSlots);
  }, [lutSlots]);

  useEffect(() => {
    storage.saveCreativeLooks(creativeLooks);
  }, [creativeLooks]);

  useEffect(() => {
    storage.saveFtpConfig(ftpConfig);
  }, [ftpConfig]);

  useEffect(() => {
    storage.saveMediaOverrides(media);
  }, [media]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const pushTask = useCallback(
    (label: string, kind: TransferTask['kind'], detail: string) => {
      const id = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setTasks((prev) => [
        {
          id,
          label,
          kind,
          progress: 35,
          status: 'running',
          detail,
          createdAt: nowTimeStr(),
        },
        ...prev,
      ]);
      window.setTimeout(() => {
        setTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, progress: 100, status: 'done' } : t))
        );
      }, 420);
    },
    []
  );

  const resolveCubeLut = useCallback(
    (lutId: string | null): CubeLutData | null => {
      if (!lutId) return null;
      const cached = lutCacheRef.current.get(lutId);
      if (cached) return cached;

      const item = allLuts.find((l) => l.id === lutId);
      if (!item) return null;

      let parsed: CubeLutData | null = null;
      if (item.cubeText) {
        try {
          parsed = parseCubeLut(item.cubeText, item.name);
        } catch {
          parsed = null;
        }
      } else if (item.presetId) {
        parsed = generateCubeLut(
          item.name,
          item.size || 17,
          item.presetId,
          item.gradeParams ?? DEFAULT_GRADE_PARAMS
        );
      }

      if (parsed) {
        lutCacheRef.current.set(lutId, parsed);
      }
      return parsed;
    },
    [allLuts]
  );

  const handleUpdateCamera = useCallback((patch: Partial<CameraDeviceState>) => {
    setCamera((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateExposure = useCallback((patch: Partial<CameraExposureState>) => {
    setExposure((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleCaptureShot = useCallback(
    (dataUrl: string, lutId: string | null) => {
      const nextNum = 4843 + media.length;
      const filename = `DSC0${nextNum}.JPG`;
      const newShot: MediaItem = {
        id: `cap-${Date.now()}`,
        filename,
        kind: 'JPEG',
        src: dataUrl,
        thumbnailSrc: dataUrl,
        importedToPhone: camera.autoImportOnShoot,
        isCapturedShot: true,
        isUserUploaded: true,
        rating: 0,
        flag: 'none',
        appliedLutId: lutId ?? undefined,
        exif: {
          camera: 'SONY ILCE-6700',
          lens: camera.lens,
          focalLengthMm: 35,
          aperture: exposure.aperture,
          shutter: exposure.shutter,
          iso: exposure.iso,
          ev: exposure.ev,
          whiteBalance: exposure.wb,
          pictureProfile: exposure.pictureProfile,
          resolution: '6192 × 4128',
          fileSizeBytes: 11850000,
          capturedAt: `${new Date().toISOString().slice(0, 10)} ${nowTimeStr()}`,
          metering: '多重测光',
        },
      };
      setMedia((prev) => [newShot, ...prev]);
      setCamera((prev) => ({
        ...prev,
        shutterCount: prev.shutterCount + 1,
        remainingShots: Math.max(0, prev.remainingShots - 1),
        sdUsedGb: Number((prev.sdUsedGb + 0.012).toFixed(2)),
      }));
      if (camera.autoImportOnShoot) {
        pushTask(filename, 'import', '拍摄后自动传至手机');
      }
      notify(`已拍摄 ${filename}，已加入图库`);
    },
    [camera.autoImportOnShoot, camera.lens, exposure, media.length, notify, pushTask]
  );

  const handleImportLocalFiles = useCallback(
    (files: FileList) => {
      const added: MediaItem[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        const url = URL.createObjectURL(f);
        const lower = f.name.toLowerCase();
        const kind = lower.endsWith('.arw') || lower.endsWith('.raw')
          ? 'RAW'
          : f.type.startsWith('video/') || lower.endsWith('.mp4')
          ? 'VIDEO'
          : 'JPEG';
        added.push({
          id: `local-${Date.now()}-${i}`,
          filename: f.name,
          kind,
          src: url,
          thumbnailSrc: url,
          importedToPhone: true,
          isUserUploaded: true,
          rating: 0,
          flag: 'none',
          exif: {
            camera: 'SONY ILCE-6700',
            lens: '本地导入素材',
            focalLengthMm: 35,
            aperture: 'F2.8',
            shutter: '1/250',
            iso: '400',
            ev: '0.0',
            whiteBalance: 'AWB',
            pictureProfile: '原生文件',
            resolution: '自适应',
            fileSizeBytes: f.size,
            capturedAt: `${new Date().toISOString().slice(0, 10)} ${nowTimeStr()}`,
            metering: '—',
          },
        });
      }
      setMedia((prev) => [...added, ...prev]);
      pushTask(`本地导入 ${added.length} 项素材`, 'import', added.map((a) => a.filename).slice(0, 2).join(', '));
      notify(`已从设备导入 ${added.length} 项素材到图库。`);
    },
    [notify, pushTask]
  );

  const handleMarkImported = useCallback(
    (ids: string[]) => {
      setMedia((prev) =>
        prev.map((m) => (ids.includes(m.id) ? { ...m, importedToPhone: true } : m))
      );
      pushTask(`SD1 导入 ${ids.length} 项`, 'import', '已保存至手机本地列表');
      notify(`已将 ${ids.length} 项素材标记并导入至手机。`);
    },
    [notify, pushTask]
  );

  const handleUpdateMedia = useCallback((id: string, patch: Partial<MediaItem>) => {
    setMedia((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }, []);

  const handleDeleteMedia = useCallback(
    (id: string) => {
      setMedia((prev) => prev.filter((m) => m.id !== id));
      notify('已从当前视图移除该素材。');
    },
    [notify]
  );

  const handleExportFrame = useCallback(
    (sourceCanvas: HTMLCanvasElement, item: MediaItem, withExifBorder: boolean) => {
      const w = sourceCanvas.width;
      const h = sourceCanvas.height;
      const out = document.createElement('canvas');
      if (withExifBorder) {
        const pad = Math.round(w * 0.032);
        const bottom = Math.round(w * 0.088);
        out.width = w + pad * 2;
        out.height = h + pad + bottom;
        const ctx = out.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(sourceCanvas, pad, pad);
        const fontSize = Math.max(13, Math.round(w * 0.019));
        ctx.fillStyle = '#111827';
        ctx.font = `600 ${fontSize}px sans-serif`;
        ctx.fillText(`${item.exif.camera}  ·  ${item.exif.lens}`, pad, h + pad + bottom * 0.6);
        const caption = buildExifCaption(item.exif);
        ctx.fillStyle = '#4B5563';
        ctx.font = `500 ${Math.round(fontSize * 0.9)}px monospace`;
        const tw = ctx.measureText(caption).width;
        ctx.fillText(caption, out.width - pad - tw, h + pad + bottom * 0.6);
      } else {
        out.width = w;
        out.height = h;
        const ctx = out.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(sourceCanvas, 0, 0);
      }

      const url = out.toDataURL('image/jpeg', 0.92);
      const a = document.createElement('a');
      a.href = url;
      const stem = item.filename.replace(/\.[^.]+$/, '');
      a.download = `${stem}_AlphaLink6700.jpg`;
      a.click();
      pushTask(`${stem}_AlphaLink6700.jpg`, 'frame-export', withExifBorder ? '含白色 EXIF 相框' : 'LUT 调色直出');
      notify(`已导出成片：${stem}_AlphaLink6700.jpg`);
    },
    [notify, pushTask]
  );

  const handleAddCustomLut = useCallback((lut: LutItem) => {
    lutCacheRef.current.delete(lut.id);
    setCustomLuts((prev) => [lut, ...prev]);
  }, []);

  const handleDeleteCustomLut = useCallback(
    (id: string) => {
      lutCacheRef.current.delete(id);
      setCustomLuts((prev) => prev.filter((l) => l.id !== id));
      setLutSlots((prev) => prev.map((s) => (s.lutId === id ? { ...s, lutId: null } : s)));
      notify('已删除自定义 LUT 并清空关联槽位。');
    },
    [notify]
  );

  const handleAssignSlot = useCallback(
    (slot: number, lutId: string | null) => {
      setLutSlots((prev) => prev.map((s) => (s.slot === slot ? { ...s, lutId } : s)));
      if (lutId) {
        const name = allLuts.find((l) => l.id === lutId)?.name ?? 'LUT';
        notify(`已将「${name}」写入 α6700 槽位 User ${slot}`);
      } else {
        notify(`已清空槽位 User ${slot}`);
      }
    },
    [allLuts, notify]
  );

  const handleExportCubeFile = useCallback(
    async (lut: CubeLutData, filename: string) => {
      const text = serializeCubeLut(lut);
      const mode = await saveCubeLutOutput(text, filename);
      pushTask(
        filename,
        'lut-export',
        mode === 'saf-sd'
          ? `已直写 SD 卡 /PRIVATE/SONY/PRO/LUT/${filename}`
          : mode === 'app-storage'
          ? `已写入应用目录 PRIVATE/SONY/PRO/LUT/${filename}`
          : `${lut.size}³ .cube（可拷贝至 /PRIVATE/SONY/PRO/LUT/）`
      );
      notify(
        mode === 'saf-sd'
          ? `已直接写入 SD 卡 /PRIVATE/SONY/PRO/LUT/${filename}`
          : mode === 'app-storage'
          ? `已写入手机应用目录 PRIVATE/SONY/PRO/LUT/${filename}`
          : `已导出 ${filename}，拷贝至 SD 卡 /PRIVATE/SONY/PRO/LUT/ 即可导入 α6700`
      );
    },
    [notify, pushTask]
  );

  const handleAddMediaFile = useCallback((item: MediaItem) => {
    setMedia((prev) => [item, ...prev]);
  }, []);

  const handleRecordWatermarkExport = useCallback(
    (filename: string, detail: string) => {
      pushTask(filename, 'frame-export', detail);
    },
    [pushTask]
  );

  const handleAddCreativeLook = useCallback((recipe: CreativeLookRecipe) => {
    setCreativeLooks((prev) => [recipe, ...prev]);
  }, []);

  const handleDeleteCreativeLook = useCallback(
    (id: string) => {
      setCreativeLooks((prev) => prev.filter((r) => r.id !== id));
      notify('已删除创意风格配方。');
    },
    [notify]
  );

  const handleExportBackup = useCallback(() => {
    const payload: AppBackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      camera: {
        connectionMode: camera.connectionMode,
        cameraEndpoint: camera.cameraEndpoint,
        autoTimeSync: camera.autoTimeSync,
        gpsTagging: camera.gpsTagging,
        powerOffTransfer: camera.powerOffTransfer,
        autoImportOnShoot: camera.autoImportOnShoot,
        rawImportMode: camera.rawImportMode,
      },
      exposure,
      lutSlots,
      customLuts,
      creativeLooks,
      ftpConfig,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AlphaLink6700_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushTask('相机配置与 LUT 备份 JSON', 'backup', `含 ${customLuts.length} 个自定义 LUT 与 16 个槽位`);
    notify('已导出完整参数备份 JSON。');
  }, [camera, creativeLooks, customLuts, exposure, ftpConfig, lutSlots, notify, pushTask]);

  const handleRestoreFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as Partial<AppBackupPayload>;
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid backup object');
      }
      if (parsed.camera && typeof parsed.camera === 'object') {
        const nextCam = { ...parsed.camera };
        if (typeof nextCam.cameraEndpoint === 'string') {
          try {
            const u = new URL(nextCam.cameraEndpoint);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') {
              delete nextCam.cameraEndpoint;
            }
          } catch {
            delete nextCam.cameraEndpoint;
          }
        }
        setCamera((prev) => ({ ...prev, ...nextCam }));
      }
      if (parsed.exposure && typeof parsed.exposure === 'object') setExposure(parsed.exposure);
      if (Array.isArray(parsed.customLuts)) {
        lutCacheRef.current.clear();
        setCustomLuts(parsed.customLuts);
      }
      if (Array.isArray(parsed.lutSlots) && parsed.lutSlots.length === 16) {
        setLutSlots(parsed.lutSlots);
      }
      if (Array.isArray(parsed.creativeLooks)) setCreativeLooks(parsed.creativeLooks);
      if (parsed.ftpConfig && typeof parsed.ftpConfig === 'object') setFtpConfig(parsed.ftpConfig);
      notify('已成功恢复相机设置、LUT 槽位与配方备份。');
    } catch {
      notify('备份文件格式无效，请选择由 AlphaLink 6700 导出的 JSON。');
    }
  };

  const handleResetAppData = useCallback(() => {
    storage.clearAll();
    lutCacheRef.current.clear();
    setCamera(INITIAL_CAMERA_STATE);
    setExposure(INITIAL_EXPOSURE_STATE);
    setCustomLuts([]);
    setLutSlots(INITIAL_LUT_SLOTS);
    setCreativeLooks(INITIAL_CREATIVE_LOOKS);
    setFtpConfig(INITIAL_FTP_CONFIG);
    setMedia(INITIAL_MEDIA_ITEMS);
    setTasks([]);
    notify('已清空本地缓存并恢复出厂默认状态。');
  }, [notify]);

  const lutSlotsUsed = useMemo(() => lutSlots.filter((s) => Boolean(s.lutId)).length, [lutSlots]);
  const importedCount = useMemo(() => media.filter((m) => m.importedToPhone).length, [media]);
  const freeStorageGb = Math.max(0.5, camera.sdTotalGb - camera.sdUsedGb);

  return (
    <div className="min-h-dvh bg-[#0C0D0F] text-[#F1F2F4]">
      <input
        ref={restoreInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleRestoreFile(f);
          e.target.value = '';
        }}
      />

      {/* Top Navigation Bar (Strict 3-zone Desktop contract, compact 52px Mobile bar) */}
      <header className="sticky top-0 z-30 h-[52px] border-b border-white/[0.08] bg-[#0C0D0F]/90 backdrop-blur-md lg:h-[60px]">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setTab('connect')}
            className="font-display shrink-0 whitespace-nowrap text-base font-bold tracking-tight text-white transition hover:text-[#FF5B22] lg:text-lg"
          >
            AlphaLink 6700
          </button>

          {/* Zone 2: Desktop single-line nav links */}
          <nav className="hidden items-center gap-6 md:flex" aria-label="主导航">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative min-h-[40px] shrink-0 whitespace-nowrap px-1 text-sm font-medium transition ${
                    active ? 'text-white' : 'text-[#9DA3AE] hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#FF5B22]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex shrink-0 items-center">
            {isInstallable && !isInstalled ? (
              <button
                type="button"
                onClick={install}
                className="flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#FF5B22] px-3.5 text-xs font-semibold text-white transition hover:bg-[#FF6E3B]"
              >
                <Download className="h-3.5 w-3.5" />
                安装应用
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#15171B] px-3 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.08]"
              >
                <ArrowDownUp className="h-3.5 w-3.5 text-[#FF5B22]" />
                <span>队列{tasks.length > 0 ? ` (${tasks.length})` : ''}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-5 sm:px-6 md:pb-12 lg:pt-7">
        {tab === 'connect' && (
          <ConnectView
            camera={camera}
            lutSlotsUsed={lutSlotsUsed}
            importedCount={importedCount}
            totalMediaCount={media.length}
            onUpdateCamera={handleUpdateCamera}
            onNavigate={setTab}
            onExportBackup={handleExportBackup}
            onTriggerRestore={() => restoreInputRef.current?.click()}
            onNotify={notify}
          />
        )}

        {tab === 'monitor' && (
          <MonitorView
            exposure={exposure}
            luts={allLuts}
            lutSlots={lutSlots}
            resolveCubeLut={resolveCubeLut}
            batteryPercent={camera.batteryPercent}
            remainingShots={camera.remainingShots}
            onUpdateExposure={handleUpdateExposure}
            onCaptureShot={handleCaptureShot}
            onNotify={notify}
          />
        )}

        {tab === 'gallery' && (
          <GalleryView
            media={media}
            luts={allLuts}
            resolveCubeLut={resolveCubeLut}
            onImportLocalFiles={handleImportLocalFiles}
            onMarkImported={handleMarkImported}
            onUpdateMedia={handleUpdateMedia}
            onDeleteMedia={handleDeleteMedia}
            onExportFrame={handleExportFrame}
            onNotify={notify}
          />
        )}

        {tab === 'lut' && (
          <LutLabView
            luts={allLuts}
            lutSlots={lutSlots}
            media={media}
            creativeLooks={creativeLooks}
            resolveCubeLut={resolveCubeLut}
            onAddCustomLut={handleAddCustomLut}
            onDeleteCustomLut={handleDeleteCustomLut}
            onAssignSlot={handleAssignSlot}
            onExportCubeFile={handleExportCubeFile}
            onAddCreativeLook={handleAddCreativeLook}
            onDeleteCreativeLook={handleDeleteCreativeLook}
            onNotify={notify}
          />
        )}

        {tab === 'watermark' && (
          <WatermarkStudioView
            media={media}
            luts={allLuts}
            resolveCubeLut={resolveCubeLut}
            onAddMediaFile={handleAddMediaFile}
            onRecordExport={handleRecordWatermarkExport}
            onNotify={notify}
          />
        )}

        {tab === 'tools' && (
          <ToolsView
            freeStorageGb={freeStorageGb}
            ftpConfig={ftpConfig}
            onUpdateFtp={(patch) => setFtpConfig((prev) => ({ ...prev, ...patch }))}
            onExportBackup={handleExportBackup}
            onResetAppData={handleResetAppData}
            onNotify={notify}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (60px height + 52px top = 112px <= 15% of 844px) */}
      <nav
        aria-label="移动端底部导航"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#0C0D0F]/95 pb-safe backdrop-blur-md md:hidden"
      >
        <div className="grid h-[60px] grid-cols-6 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  active ? 'text-[#FF5B22]' : 'text-[#9DA3AE]'
                }`}
              >
                <Icon className="h-[20px] w-[20px]" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed left-4 top-[62px] z-40 rounded-lg border border-amber-500/40 bg-amber-950/90 px-3 py-1.5 text-xs text-amber-200 shadow-lg"
        >
          离线模式：已启用本地缓存，LUT 与导入工具仍可正常使用
        </div>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[76px] left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl border border-white/[0.12] bg-[#1C1F25]/95 px-4 py-3 text-center text-xs font-medium text-white shadow-xl backdrop-blur-md md:bottom-6"
        >
          {toast}
        </div>
      )}

      <TransferDrawer
        open={drawerOpen}
        tasks={tasks}
        onClose={() => setDrawerOpen(false)}
        onClearDone={() => setTasks((prev) => prev.filter((t) => t.status !== 'done'))}
      />
    </div>
  );
}
