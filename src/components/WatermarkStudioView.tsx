import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ImagePlus,
  Layers,
  RotateCcw,
  Sparkles,
  Check,
  Images,
} from 'lucide-react';
import {
  ACCENT_HEX,
  renderWatermarkedCanvas,
  WATERMARK_TEMPLATES,
  type AccentColorId,
  type WatermarkConfig,
  type WatermarkTemplateId,
} from '../lib/watermarkRenderer';
import { parseJpegExif } from '../lib/exifReader';
import { saveImageOutput } from '../lib/nativeBridge';
import type { CubeLutData, LutItem, MediaItem } from '../types/camera';

interface WatermarkStudioViewProps {
  media: MediaItem[];
  luts: LutItem[];
  resolveCubeLut: (lutId: string | null) => CubeLutData | null;
  onAddMediaFile: (item: MediaItem) => void;
  onRecordExport: (filename: string, detail: string) => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_CONFIG: WatermarkConfig = {
  template: 'frosted-glass',
  cameraText: 'SONY α6700',
  lensText: 'E 16-55mm F2.8 G',
  focalText: '35mm',
  apertureText: 'F2.8',
  shutterText: '1/125',
  isoText: 'ISO 1600',
  dateText: '2026-12-22 19:42',
  locationText: 'Nanjing · 秦淮河',
  authorText: 'AlphaLink Studio',
  filmStockText: 'KODAK 2383',
  showBrandMark: true,
  showDateStamp: false,
  showLightLeak: false,
  showShadow: true,
  accent: 'alpha-orange',
  paddingScale: 1.0,
  cornerRadius: 10,
  maxOutputEdge: 2400,
};

const ACCENT_OPTIONS: Array<{ id: AccentColorId; label: string }> = [
  { id: 'alpha-orange', label: 'α橙' },
  { id: 'leica-red', label: '经典红' },
  { id: 'warm-gold', label: '暖金' },
  { id: 'obsidian', label: '曜石黑' },
  { id: 'pure-white', label: '纯白' },
];

export function WatermarkStudioView({
  media,
  luts,
  resolveCubeLut,
  onAddMediaFile,
  onRecordExport,
  onNotify,
}: WatermarkStudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  const imageMedia = useMemo(() => media.filter((m) => m.kind !== 'VIDEO'), [media]);
  const [activeMediaId, setActiveMediaId] = useState<string>(imageMedia[0]?.id ?? '');
  const [config, setConfig] = useState<WatermarkConfig>(DEFAULT_CONFIG);
  const [lutId, setLutId] = useState<string>('');
  const [lutIntensity, setLutIntensity] = useState<number>(100);
  const [loadedSrc, setLoadedSrc] = useState<string>('');
  const [outDims, setOutDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [styleFilter, setStyleFilter] = useState<'全部' | '一行水印' | '光影水印' | 'Dazz 胶片' | '典藏画框'>('全部');
  const [batchExporting, setBatchExporting] = useState(false);

  const activeMedia = imageMedia.find((m) => m.id === activeMediaId) ?? imageMedia[0];
  const activeLut = useMemo(() => (lutId ? resolveCubeLut(lutId) : null), [lutId, resolveCubeLut]);

  // Populate config when user switches sample photo
  const applyMediaExif = (item: MediaItem) => {
    const landmarkMap: Record<string, string> = {
      'media-001': 'Nanjing · 秦淮河',
      'media-002': 'Nanjing · 紫金山',
      'media-003': 'Nanjing · 玄武湖',
      'media-004': 'Nanjing · 梧桐大道',
      'media-005': 'Nanjing · 梧桐大道',
      'media-006': 'Nanjing · Studio',
    };
    setActiveMediaId(item.id);
    setConfig((prev) => ({
      ...prev,
      cameraText: item.exif.camera.replace('ILCE-6700', 'α6700'),
      lensText: item.exif.lens,
      focalText: `${item.exif.focalLengthMm}mm`,
      apertureText: item.exif.aperture,
      shutterText: item.exif.shutter,
      isoText: `ISO ${item.exif.iso}`,
      dateText: item.exif.capturedAt,
      locationText: landmarkMap[item.id] ?? prev.locationText,
    }));
  };

  // Load image bytes when activeMedia changes
  useEffect(() => {
    if (!activeMedia) return undefined;
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (!active) return;
      loadedImgRef.current = img;
      setLoadedSrc(activeMedia.src);
    };
    img.src = activeMedia.src;
    return () => {
      active = false;
    };
  }, [activeMedia]);

  // Re-render live preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = loadedImgRef.current;
    if (!canvas || !img || !activeMedia || loadedSrc !== activeMedia.src) return;

    const previewConfig: WatermarkConfig = { ...config, maxOutputEdge: 1400 };
    const { width, height } = renderWatermarkedCanvas(
      canvas,
      img,
      previewConfig,
      activeLut,
      lutIntensity / 100
    );
    setOutDims({ w: width, h: height });
  }, [loadedSrc, activeMedia, config, activeLut, lutIntensity]);

  const handleImportPhoto = async (files: FileList) => {
    const f = files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    let parsedExif: ReturnType<typeof parseJpegExif> = {};
    try {
      const buf = await f.arrayBuffer();
      parsedExif = parseJpegExif(buf);
    } catch {
      parsedExif = {};
    }

    const newItem: MediaItem = {
      id: `wm-${Date.now()}`,
      filename: f.name,
      kind: 'JPEG',
      src: url,
      thumbnailSrc: url,
      importedToPhone: true,
      isUserUploaded: true,
      rating: 0,
      flag: 'none',
      exif: {
        camera: parsedExif.camera || 'SONY α6700',
        lens: parsedExif.lens || 'E 16-55mm F2.8 G',
        focalLengthMm: parsedExif.focalLengthMm || 35,
        aperture: parsedExif.aperture || 'F2.8',
        shutter: parsedExif.shutter || '1/250',
        iso: parsedExif.iso || '400',
        ev: '0.0',
        whiteBalance: 'AWB',
        pictureProfile: '原生直出',
        resolution: '原图尺寸',
        fileSizeBytes: f.size,
        capturedAt: parsedExif.capturedAt || new Date().toISOString().slice(0, 16).replace('T', ' '),
        metering: '多重测光',
      },
    };
    onAddMediaFile(newItem);
    applyMediaExif(newItem);
    const hasRealExif = Boolean(parsedExif.aperture || parsedExif.shutter || parsedExif.camera);
    onNotify(
      hasRealExif
        ? `已导入 ${f.name} 并自动读取真实 EXIF（${newItem.exif.camera} · ${newItem.exif.aperture} · ${newItem.exif.shutter}）`
        : `已导入 ${f.name}，可在右侧手动完善水印参数。`
    );
  };

  const handleExportSingle = async () => {
    const img = loadedImgRef.current;
    if (!img || !activeMedia) return;
    const off = document.createElement('canvas');
    renderWatermarkedCanvas(off, img, config, activeLut, lutIntensity / 100);
    const dataUrl = off.toDataURL('image/jpeg', 0.94);
    const stem = activeMedia.filename.replace(/\.[^.]+$/, '');
    const outName = `${stem}_${config.template}.jpg`;
    const mode = await saveImageOutput(dataUrl, outName);
    const templateLabel = WATERMARK_TEMPLATES.find((t) => t.id === config.template)?.name ?? '水印成片';
    onRecordExport(outName, `${templateLabel} · ${off.width}×${off.height}`);
    onNotify(
      mode === 'native'
        ? `已保存水印成片到手机相册 AlphaLink6700/${outName}`
        : `已导出水印成片：${outName}（${off.width}×${off.height}）`
    );
  };

  const handleBatchExport = async () => {
    if (imageMedia.length === 0) return;
    setBatchExporting(true);
    const targets = imageMedia.slice(0, 4);
    let doneCount = 0;

    for (const item of targets) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = async () => {
          const off = document.createElement('canvas');
          const perItemCfg: WatermarkConfig = {
            ...config,
            cameraText: item.exif.camera.replace('ILCE-6700', 'α6700'),
            lensText: item.exif.lens,
            focalText: `${item.exif.focalLengthMm}mm`,
            apertureText: item.exif.aperture,
            shutterText: item.exif.shutter,
            isoText: `ISO ${item.exif.iso}`,
            dateText: item.exif.capturedAt,
            maxOutputEdge: 1400,
          };
          renderWatermarkedCanvas(off, img, perItemCfg, activeLut, lutIntensity / 100);
          const dataUrl = off.toDataURL('image/jpeg', 0.9);
          const stem = item.filename.replace(/\.[^.]+$/, '');
          await saveImageOutput(dataUrl, `${stem}_${config.template}.jpg`);
          doneCount += 1;
          resolve();
        };
        img.onerror = () => resolve();
        img.src = item.src;
      });
    }

    setBatchExporting(false);
    onRecordExport(`批量导出 ${doneCount} 张水印`, WATERMARK_TEMPLATES.find((t) => t.id === config.template)?.name ?? '');
    onNotify(`已完成 ${doneCount} 张照片批量水印导出。`);
  };

  const visibleTemplates = useMemo(
    () =>
      styleFilter === '全部'
        ? WATERMARK_TEMPLATES
        : WATERMARK_TEMPLATES.filter((t) => t.styleGroup === styleFilter),
    [styleFilter]
  );

  const selectTemplate = (id: WatermarkTemplateId) => {
    setConfig((prev) => ({
      ...prev,
      template: id,
      showDateStamp: id === 'dazz-polaroid' || id === 'dazz-filmstrip' ? true : prev.showDateStamp,
      showLightLeak: id === 'dazz-polaroid' ? true : prev.showLightLeak,
    }));
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#15171B] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-lg font-semibold text-[#F1F2F4]">光影与胶片水印工坊</h1>
          <p className="mt-0.5 text-xs text-[#9DA3AE]">
            融合一行水印、光影毛玻璃与 Dazz 胶片风格，支持自动读取真实 EXIF、叠加 3D LUT 与批量出片
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) handleImportPhoto(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1C1F25] px-4 text-xs font-medium text-[#F1F2F4] transition hover:bg-white/[0.1]"
          >
            <ImagePlus className="h-4 w-4 text-[#FF5B22]" />
            导入相册原图
          </button>

          <button
            type="button"
            onClick={handleBatchExport}
            disabled={batchExporting}
            className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1C1F25] px-3.5 text-xs font-medium text-[#C7CCD6] transition hover:bg-white/[0.1] disabled:opacity-50"
          >
            <Images className="h-4 w-4" />
            {batchExporting ? '批量导出中...' : '批量导出'}
          </button>

          <button
            type="button"
            onClick={handleExportSingle}
            className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#FF5B22] px-4 text-xs font-semibold text-white transition hover:bg-[#FF6E3B]"
          >
            <Download className="h-4 w-4" />
            导出高清成片
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Live Canvas & Template Gallery */}
        <div className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#090A0C]">
            <div className="flex min-h-[300px] items-center justify-center p-4 sm:min-h-[420px] sm:p-6">
              <canvas
                ref={canvasRef}
                data-testid="watermark-canvas"
                role="img"
                aria-label={`水印预览画布：${activeMedia?.filename ?? ''}`}
                className="max-h-[58vh] w-auto max-w-full rounded-sm shadow-2xl"
              />
            </div>
            {outDims.w > 0 && (
              <div className="flex items-center justify-between border-t border-white/[0.06] bg-[#0C0D0F]/80 px-4 py-2 text-[11px] text-[#9DA3AE]">
                <span className="truncate">{activeMedia?.filename ?? ''}</span>
                <span className="font-mono-num shrink-0 text-[#C7CCD6]">
                  预览 {outDims.w} × {outDims.h}
                </span>
              </div>
            )}
          </div>

          {/* Photo Picker Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {imageMedia.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => applyMediaExif(item)}
                aria-label={`选择照片 ${item.filename}`}
                className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-xl border transition ${
                  activeMedia?.id === item.id
                    ? 'border-[#FF5B22] ring-1 ring-[#FF5B22]'
                    : 'border-white/[0.1] opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={item.thumbnailSrc}
                  alt={item.filename}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>

          {/* Template Picker */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F1F2F4]">水印模板 ({visibleTemplates.length})</h2>
              <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#0C0D0F] p-0.5 no-scrollbar">
                {(['全部', '光影水印', '一行水印', 'Dazz 胶片', '典藏画框'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setStyleFilter(g)}
                    className={`min-h-[30px] shrink-0 whitespace-nowrap rounded-md px-2.5 text-[11px] font-medium transition ${
                      styleFilter === g ? 'bg-[#1C1F25] text-white' : 'text-[#9DA3AE] hover:text-white'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {visibleTemplates.map((tpl) => {
                const active = config.template === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => selectTemplate(tpl.id)}
                    className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-[#FF5B22]/75 bg-[#FF5B22]/12 text-white'
                        : 'border-white/[0.06] bg-[#1C1F25] text-[#C7CCD6] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{tpl.name}</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[#9DA3AE]">{tpl.desc}</p>
                    </div>
                    {active && <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5B22]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Customizer Panel */}
        <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#F1F2F4]">参数与视觉微调</h2>
            <button
              type="button"
              onClick={() => setConfig(DEFAULT_CONFIG)}
              className="flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-xs text-[#9DA3AE] hover:bg-white/[0.08] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置
            </button>
          </div>

          {/* Camera / Lens / EXIF Fields */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <label className="col-span-2 block">
              <span className="text-[#9DA3AE]">机身型号</span>
              <input
                type="text"
                value={config.cameraText}
                onChange={(e) => setConfig((p) => ({ ...p, cameraText: e.target.value }))}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white focus:border-[#FF5B22] focus:outline-none"
              />
            </label>
            <label className="col-span-2 block">
              <span className="text-[#9DA3AE]">镜头名称</span>
              <input
                type="text"
                value={config.lensText}
                onChange={(e) => setConfig((p) => ({ ...p, lensText: e.target.value }))}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white focus:border-[#FF5B22] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">焦距</span>
              <input
                type="text"
                value={config.focalText}
                onChange={(e) => setConfig((p) => ({ ...p, focalText: e.target.value }))}
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">光圈</span>
              <input
                type="text"
                value={config.apertureText}
                onChange={(e) => setConfig((p) => ({ ...p, apertureText: e.target.value }))}
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">快门</span>
              <input
                type="text"
                value={config.shutterText}
                onChange={(e) => setConfig((p) => ({ ...p, shutterText: e.target.value }))}
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">ISO</span>
              <input
                type="text"
                value={config.isoText}
                onChange={(e) => setConfig((p) => ({ ...p, isoText: e.target.value }))}
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">拍摄地点</span>
              <input
                type="text"
                value={config.locationText}
                onChange={(e) => setConfig((p) => ({ ...p, locationText: e.target.value }))}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">胶片/色标文本</span>
              <input
                type="text"
                value={config.filmStockText}
                onChange={(e) => setConfig((p) => ({ ...p, filmStockText: e.target.value }))}
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">拍摄日期</span>
              <input
                type="text"
                value={config.dateText}
                onChange={(e) => setConfig((p) => ({ ...p, dateText: e.target.value }))}
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
            <label className="block">
              <span className="text-[#9DA3AE]">摄影师署名</span>
              <input
                type="text"
                value={config.authorText}
                onChange={(e) => setConfig((p) => ({ ...p, authorText: e.target.value }))}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              />
            </label>
          </div>

          {/* 3D LUT Combo */}
          <div className="space-y-2.5 border-t border-white/[0.07] pt-3.5">
            <div className="flex items-center gap-1.5 text-xs text-[#9DA3AE]">
              <Layers className="h-3.5 w-3.5 text-[#FF5B22]" />
              <span>出片前叠加 3D LUT 调色</span>
            </div>
            <div className="flex gap-2">
              <select
                aria-label="选择叠加 LUT"
                value={lutId}
                onChange={(e) => setLutId(e.target.value)}
                className="min-h-[40px] flex-1 rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              >
                <option value="">不叠加 LUT（保持原色）</option>
                {luts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.size}³)
                  </option>
                ))}
              </select>
              <span className="font-mono-num flex min-h-[40px] w-12 items-center justify-center rounded-xl bg-[#0C0D0F] text-xs text-[#C7CCD6]">
                {lutIntensity}%
              </span>
            </div>
            {lutId && (
              <input
                type="range"
                min={0}
                max={100}
                value={lutIntensity}
                onChange={(e) => setLutIntensity(Number(e.target.value))}
                className="dial-slider w-full"
              />
            )}
          </div>

          {/* Accent & Frame Styling */}
          <div className="space-y-3 border-t border-white/[0.07] pt-3.5">
            <div>
              <span className="text-xs text-[#9DA3AE]">铭牌强调色</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ACCENT_OPTIONS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, accent: a.id }))}
                    className={`flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs transition ${
                      config.accent === a.id
                        ? 'border-white/50 bg-[#1C1F25] text-white'
                        : 'border-white/[0.08] bg-[#0C0D0F] text-[#9DA3AE]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-white/20"
                      style={{ backgroundColor: ACCENT_HEX[a.id] }}
                    />
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <div className="mb-1 flex justify-between text-[#9DA3AE]">
                  <span>画框留白</span>
                  <span className="font-mono-num">{config.paddingScale.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.1}
                  value={config.paddingScale}
                  onChange={(e) => setConfig((p) => ({ ...p, paddingScale: Number(e.target.value) }))}
                  className="dial-slider w-full"
                />
              </label>

              <label className="block">
                <div className="mb-1 flex justify-between text-[#9DA3AE]">
                  <span>照片圆角</span>
                  <span className="font-mono-num">{config.cornerRadius}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={28}
                  step={1}
                  value={config.cornerRadius}
                  onChange={(e) => setConfig((p) => ({ ...p, cornerRadius: Number(e.target.value) }))}
                  className="dial-slider w-full"
                />
              </label>
            </div>

            {/* Film & Optical Effect Toggles */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                { key: 'showBrandMark' as const, label: '显示 α 徽标' },
                { key: 'showShadow' as const, label: '立体画框阴影' },
                { key: 'showDateStamp' as const, label: 'Dazz 橙色日期戳' },
                { key: 'showLightLeak' as const, label: '胶片漏光氛围' },
              ].map((toggle) => (
                <button
                  key={toggle.key}
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, [toggle.key]: !p[toggle.key] }))}
                  className={`flex min-h-[38px] items-center justify-between rounded-xl px-3 transition ${
                    config[toggle.key]
                      ? 'bg-[#FF5B22]/18 text-white ring-1 ring-[#FF5B22]/50'
                      : 'bg-[#0C0D0F] text-[#9DA3AE] hover:bg-white/[0.06]'
                  }`}
                >
                  <span>{toggle.label}</span>
                  {config[toggle.key] && <Sparkles className="h-3.5 w-3.5 text-[#FF5B22]" />}
                </button>
              ))}
            </div>

            <label className="block text-xs">
              <span className="text-[#9DA3AE]">导出分辨率长边</span>
              <select
                value={config.maxOutputEdge}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    maxOutputEdge: Number(e.target.value) as 1400 | 2400 | 4096,
                  }))
                }
                className="font-mono-num mt-1 min-h-[38px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-white"
              >
                <option value={1400}>1400px (社交分享轻量)</option>
                <option value={2400}>2400px (高清推荐)</option>
                <option value={4096}>4096px (4K 冲印级)</option>
              </select>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
