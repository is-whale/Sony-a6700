import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Flag,
  ImagePlus,
  Star,
  Trash2,
  X,
  Film,
  FileSpreadsheet,
  SlidersHorizontal,
} from 'lucide-react';
import { buildExifCaption, formatDurationZh, formatFileSize } from '../lib/optics';
import type { CubeLutData, CullFlag, LutItem, MediaItem, MediaKind } from '../types/camera';
import { CameraCanvas } from './CameraCanvas';

interface GalleryViewProps {
  media: MediaItem[];
  luts: LutItem[];
  resolveCubeLut: (lutId: string | null) => CubeLutData | null;
  onImportLocalFiles: (files: FileList) => void;
  onMarkImported: (ids: string[]) => void;
  onUpdateMedia: (id: string, patch: Partial<MediaItem>) => void;
  onDeleteMedia: (id: string) => void;
  onExportFrame: (canvas: HTMLCanvasElement, item: MediaItem, withExifBorder: boolean) => void;
  onNotify: (msg: string) => void;
}

type FilterKey = 'ALL' | MediaKind | 'IMPORTED' | 'PICKED';

export function GalleryView({
  media,
  luts,
  resolveCubeLut,
  onImportLocalFiles,
  onMarkImported,
  onUpdateMedia,
  onDeleteMedia,
  onExportFrame,
  onNotify,
}: GalleryViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inspectorCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [filter, setFilter] = useState<FilterKey>('ALL');
  const [minStars, setMinStars] = useState<number>(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchMode, setBatchMode] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [inspectLutId, setInspectLutId] = useState<string>('');
  const [inspectIntensity, setInspectIntensity] = useState<number>(100);
  const [inspectSplit, setInspectSplit] = useState<number>(0);
  const [exportBorder, setExportBorder] = useState<boolean>(true);

  const filtered = useMemo(() => {
    return media.filter((item) => {
      if (minStars > 0 && item.rating < minStars) return false;
      if (filter === 'ALL') return true;
      if (filter === 'IMPORTED') return item.importedToPhone;
      if (filter === 'PICKED') return item.flag === 'pick';
      return item.kind === filter;
    });
  }, [media, filter, minStars]);

  const activeItem = inspectId ? media.find((m) => m.id === inspectId) ?? null : null;
  const activeLutData = useMemo(() => {
    if (!inspectLutId) return null;
    return resolveCubeLut(inspectLutId);
  }, [inspectLutId, resolveCubeLut]);

  const openInspector = (item: MediaItem) => {
    setInspectId(item.id);
    setInspectLutId(item.appliedLutId || '');
    setInspectIntensity(100);
    setInspectSplit(0);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchImport = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    onMarkImported(ids);
    setSelectedIds(new Set());
    setBatchMode(false);
  };

  const handleExportCsv = () => {
    const headers = ['文件名', '格式', '星级', '标记', '焦距', '光圈', '快门', 'ISO', '已导入'];
    const rows = filtered.map((m) => [
      m.filename,
      m.kind,
      m.rating,
      m.flag === 'pick' ? '采用' : m.flag === 'reject' ? '弃用' : '未标记',
      `${m.exif.focalLengthMm}mm`,
      m.exif.aperture,
      m.exif.shutter,
      m.exif.iso,
      m.importedToPhone ? '是' : '否',
    ]);
    const escapeCsv = (val: string | number) => {
      const s = String(val);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [headers, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AlphaLink6700_选片清单_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`已导出 ${filtered.length} 条选片记录为 CSV 清单（支持导入 Lightroom）。`);
  };

  const cycleFlag = (flag: CullFlag): CullFlag => {
    if (flag === 'none') return 'pick';
    if (flag === 'pick') return 'reject';
    return 'none';
  };

  const counts = useMemo(
    () => ({
      ALL: media.length,
      RAW: media.filter((m) => m.kind === 'RAW').length,
      JPEG: media.filter((m) => m.kind === 'JPEG').length,
      VIDEO: media.filter((m) => m.kind === 'VIDEO').length,
      PICKED: media.filter((m) => m.flag === 'pick').length,
      IMPORTED: media.filter((m) => m.importedToPhone).length,
    }),
    [media]
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#15171B] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-lg font-semibold text-[#F1F2F4]">SD 卡素材与导入图库</h1>
          <p className="mt-0.5 text-xs text-[#9DA3AE]">
            共 {media.length} 项 · 已导入手机 {counts.IMPORTED} 项 · 支持直接从安卓相册导入本地照片套用 LUT
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,.arw,.raw"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onImportLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#FF5B22] px-4 text-xs font-semibold text-white transition hover:bg-[#FF6E3B]"
          >
            <ImagePlus className="h-4 w-4" />
            导入本地文件
          </button>

          <button
            type="button"
            onClick={() => {
              setBatchMode((v) => !v);
              setSelectedIds(new Set());
            }}
            className={`min-h-[42px] whitespace-nowrap rounded-xl px-3.5 text-xs font-medium transition ${
              batchMode ? 'bg-white text-[#0C0D0F]' : 'bg-[#1C1F25] text-[#F1F2F4] hover:bg-white/[0.1]'
            }`}
          >
            {batchMode ? '退出多选' : '批量导入'}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1C1F25] px-3.5 text-xs font-medium text-[#C7CCD6] transition hover:bg-white/[0.1]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            导出选片 CSV
          </button>
        </div>
      </div>

      {/* Filter Tabs & Rating */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 overflow-x-auto rounded-xl bg-[#15171B] p-1 no-scrollbar">
          {(
            [
              { key: 'ALL', label: `全部 ${counts.ALL}` },
              { key: 'RAW', label: `RAW ${counts.RAW}` },
              { key: 'JPEG', label: `JPEG ${counts.JPEG}` },
              { key: 'VIDEO', label: `视频 ${counts.VIDEO}` },
              { key: 'PICKED', label: `采用 ${counts.PICKED}` },
              { key: 'IMPORTED', label: `已导入 ${counts.IMPORTED}` },
            ] as Array<{ key: FilterKey; label: string }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition ${
                filter === t.key ? 'bg-[#1C1F25] text-white shadow-sm' : 'text-[#9DA3AE] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs text-[#9DA3AE]">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>最低星级</span>
          <select
            value={minStars}
            onChange={(e) => setMinStars(Number(e.target.value))}
            className="min-h-[36px] rounded-lg border border-white/[0.1] bg-[#15171B] px-2.5 text-xs text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
          >
            <option value={0}>不限</option>
            <option value={3}>3 星及以上</option>
            <option value={4}>4 星及以上</option>
            <option value={5}>仅 5 星精选</option>
          </select>
        </label>
      </div>

      {/* Batch Action Bar */}
      {batchMode && selectedIds.size > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-[#FF5B22]/40 bg-[#FF5B22]/10 px-4 py-3 text-sm">
          <span className="text-[#F1F2F4]">已选择 {selectedIds.size} 项素材</span>
          <button
            type="button"
            onClick={handleBatchImport}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#FF5B22] px-4 text-xs font-semibold text-white hover:bg-[#FF6E3B]"
          >
            <Download className="h-3.5 w-3.5" />
            一键导入手机
          </button>
        </div>
      )}

      {/* Media Grid */}
      {filtered.length === 0 ? (
        <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-[#15171B] text-center text-sm text-[#9DA3AE]">
          <p>当前筛选条件下没有素材</p>
          <button
            type="button"
            onClick={() => {
              setFilter('ALL');
              setMinStars(0);
            }}
            className="mt-3 min-h-[38px] rounded-lg bg-[#1C1F25] px-4 text-xs font-medium text-white hover:bg-white/[0.1]"
          >
            重置筛选
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const selected = selectedIds.has(item.id);
            return (
              <article
                key={item.id}
                className={`group overflow-hidden rounded-2xl border bg-[#15171B] transition ${
                  selected ? 'border-[#FF5B22]' : 'border-white/[0.08] hover:border-white/[0.18]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => (batchMode ? toggleSelect(item.id) : openInspector(item))}
                  className="relative block aspect-[4/3] w-full overflow-hidden bg-[#090A0C] text-left focus-visible:outline-2 focus-visible:outline-[#FF5B22]"
                  aria-label={`查看 ${item.filename}`}
                >
                  <img
                    src={item.thumbnailSrc}
                    alt={`${item.filename} 预览缩略图`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
                  <div className="font-mono-num absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-white/95">
                    <span>
                      {item.kind}
                      {item.kind === 'VIDEO' && item.durationSec
                        ? ` · ${formatDurationZh(item.durationSec)}`
                        : ''}
                    </span>
                    <span>{item.importedToPhone ? '已导入' : '位于 SD1'}</span>
                  </div>

                  {batchMode && (
                    <div
                      className={`absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-md border ${
                        selected ? 'border-[#FF5B22] bg-[#FF5B22] text-white' : 'border-white/70 bg-black/50'
                      }`}
                    >
                      {selected && <Check className="h-4 w-4" />}
                    </div>
                  )}

                  {item.kind === 'VIDEO' && (
                    <div className="absolute left-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white">
                      <Film className="h-3.5 w-3.5" />
                    </div>
                  )}
                </button>

                <div className="p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-mono-num truncate text-sm font-medium text-[#F1F2F4]">
                      {item.filename}
                    </h3>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`标记 ${item.filename}`}
                        onClick={() => onUpdateMedia(item.id, { flag: cycleFlag(item.flag) })}
                        className={`flex h-7 w-7 items-center justify-center rounded-md transition hover:bg-white/[0.08] ${
                          item.flag === 'pick'
                            ? 'text-emerald-400'
                            : item.flag === 'reject'
                            ? 'text-red-400'
                            : 'text-[#6B7280]'
                        }`}
                      >
                        <Flag className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`提高 ${item.filename} 星级`}
                        onClick={() =>
                          onUpdateMedia(item.id, { rating: item.rating >= 5 ? 0 : item.rating + 1 })
                        }
                        className="flex h-7 items-center gap-0.5 rounded-md px-1.5 text-xs text-[#F59E0B] transition hover:bg-white/[0.08]"
                      >
                        <Star className={`h-3.5 w-3.5 ${item.rating > 0 ? 'fill-current' : 'text-[#6B7280]'}`} />
                        <span className="font-mono-num text-[#C7CCD6]">{item.rating}</span>
                      </button>
                    </div>
                  </div>
                  <p className="font-mono-num mt-1 truncate text-xs text-[#9DA3AE]">
                    {buildExifCaption(item.exif)} · {formatFileSize(item.exif.fileSizeBytes)}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Photo Inspector Modal (支持 LUT 实时烘焙 + 前后对比 + EXIF 相框导出) */}
      {activeItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`素材详情 ${activeItem.filename}`}
        >
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#15171B] shadow-2xl lg:flex-row">
            {/* Left Canvas Area */}
            <div className="flex flex-1 flex-col justify-center bg-[#090A0C] p-3 sm:p-4">
              <CameraCanvas
                src={activeItem.src}
                alt={activeItem.filename}
                lut={activeLutData}
                lutIntensity={inspectIntensity / 100}
                splitRatio={inspectSplit}
                maxWidth={1100}
                dataTestId="inspector-canvas"
                className={`mx-auto max-h-[55vh] w-full rounded-lg ${
                  exportBorder ? 'bg-white p-3 pb-8' : ''
                }`}
                onCanvasReady={(c) => {
                  inspectorCanvasRef.current = c;
                }}
              />
              {exportBorder && (
                <div className="mx-auto -mt-6 flex w-full items-center justify-between px-4 text-[11px] font-medium text-[#111827] sm:text-xs">
                  <span>{activeItem.exif.camera} · {activeItem.exif.lens}</span>
                  <span className="font-mono-num">{buildExifCaption(activeItem.exif)}</span>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-4 px-1 text-xs text-[#C7CCD6]">
                <label className="flex flex-1 items-center gap-2.5 min-w-[180px]">
                  <span className="whitespace-nowrap text-[#9DA3AE]">LUT 强度</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={inspectIntensity}
                    onChange={(e) => setInspectIntensity(Number(e.target.value))}
                    className="dial-slider flex-1"
                  />
                  <span className="font-mono-num w-9 text-right">{inspectIntensity}%</span>
                </label>

                <label className="flex flex-1 items-center gap-2.5 min-w-[180px]">
                  <span className="whitespace-nowrap text-[#9DA3AE]">对比分割</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(inspectSplit * 100)}
                    onChange={(e) => setInspectSplit(Number(e.target.value) / 100)}
                    className="dial-slider flex-1"
                  />
                  <span className="font-mono-num w-9 text-right">{Math.round(inspectSplit * 100)}%</span>
                </label>
              </div>
            </div>

            {/* Right Metadata & Export Panel */}
            <div className="flex w-full flex-col border-t border-white/[0.08] p-5 lg:w-[320px] lg:border-l lg:border-t-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-mono-num truncate text-base font-semibold text-[#F1F2F4]">
                    {activeItem.filename}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9DA3AE]">
                    {activeItem.kind} · {activeItem.exif.capturedAt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectId(null)}
                  aria-label="关闭素材详情"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9DA3AE] hover:bg-white/[0.08] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Rating */}
              <div className="mt-4 flex items-center justify-between border-y border-white/[0.07] py-3">
                <span className="text-xs text-[#9DA3AE]">星级评分</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`评为 ${star} 星`}
                      onClick={() => onUpdateMedia(activeItem.id, { rating: star })}
                      className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/[0.08]"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          star <= activeItem.rating ? 'fill-[#F59E0B] text-[#F59E0B]' : 'text-[#4B5563]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              {/* LUT Preset Picker */}
              <label className="mt-4 block">
                <span className="text-xs text-[#9DA3AE]">套用 3D LUT 调色</span>
                <select
                  value={inspectLutId}
                  onChange={(e) => {
                    setInspectLutId(e.target.value);
                    onUpdateMedia(activeItem.id, { appliedLutId: e.target.value || undefined });
                  }}
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                >
                  <option value="">原始色彩（不套用）</option>
                  {luts.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.size}³)
                    </option>
                  ))}
                </select>
              </label>

              {/* EXIF Detail Grid */}
              <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-[#6B7280]">镜头</dt>
                  <dd className="mt-0.5 truncate text-[#E5E7EB]">{activeItem.exif.lens}</dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">色彩配置</dt>
                  <dd className="mt-0.5 truncate text-[#E5E7EB]">{activeItem.exif.pictureProfile}</dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">分辨率</dt>
                  <dd className="font-mono-num mt-0.5 text-[#E5E7EB]">{activeItem.exif.resolution}</dd>
                </div>
                <div>
                  <dt className="text-[#6B7280]">文件体积</dt>
                  <dd className="font-mono-num mt-0.5 text-[#E5E7EB]">
                    {formatFileSize(activeItem.exif.fileSizeBytes)}
                  </dd>
                </div>
              </dl>

              <label className="mt-4 flex cursor-pointer items-center justify-between text-xs text-[#C7CCD6]">
                <span>导出时附带白色 EXIF 相框</span>
                <input
                  type="checkbox"
                  checked={exportBorder}
                  onChange={(e) => setExportBorder(e.target.checked)}
                  className="h-4 w-4 accent-[#FF5B22]"
                />
              </label>

              <div className="mt-auto space-y-2 pt-5">
                <button
                  type="button"
                  onClick={() => {
                    if (inspectorCanvasRef.current) {
                      onExportFrame(inspectorCanvasRef.current, activeItem, exportBorder);
                    }
                  }}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#FF5B22] text-sm font-semibold text-white transition hover:bg-[#FF6E3B]"
                >
                  <Download className="h-4 w-4" />
                  导出成片 JPEG
                </button>

                <div className="flex gap-2">
                  {!activeItem.importedToPhone && (
                    <button
                      type="button"
                      onClick={() => onMarkImported([activeItem.id])}
                      className="min-h-[42px] flex-1 rounded-xl bg-[#1C1F25] text-xs font-medium text-[#F1F2F4] hover:bg-white/[0.1]"
                    >
                      标为已导入
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteMedia(activeItem.id);
                      setInspectId(null);
                    }}
                    aria-label="删除此素材"
                    className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-[#1C1F25] px-3.5 text-xs text-red-400 hover:bg-red-500/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
