import { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileUp,
  Plus,
  RotateCcw,
  Trash2,
  Check,
  Save,
} from 'lucide-react';
import {
  bakeCombinedLut,
  DEFAULT_GRADE_PARAMS,
  parseCubeLut,
  serializeCubeLut,
} from '../lib/cubeLut';
import { SONY_A6700_LUT_PATH } from '../lib/optics';
import { authorizeSdCardLutFolder, isRunningInNativeApk } from '../lib/nativeBridge';
import type {
  CreativeLookRecipe,
  CubeLutData,
  LutGradeParams,
  LutItem,
  MediaItem,
  UserLutSlot,
} from '../types/camera';
import { CameraCanvas } from './CameraCanvas';

interface LutLabViewProps {
  luts: LutItem[];
  lutSlots: UserLutSlot[];
  media: MediaItem[];
  creativeLooks: CreativeLookRecipe[];
  resolveCubeLut: (lutId: string | null) => CubeLutData | null;
  onAddCustomLut: (lut: LutItem) => void;
  onDeleteCustomLut: (id: string) => void;
  onAssignSlot: (slot: number, lutId: string | null) => void;
  onExportCubeFile: (lut: CubeLutData, filename: string) => void;
  onAddCreativeLook: (recipe: CreativeLookRecipe) => void;
  onDeleteCreativeLook: (id: string) => void;
  onNotify: (msg: string) => void;
}

const GRADE_CONTROLS: Array<{
  key: keyof LutGradeParams;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'exposure', label: '曝光 EV', min: -1.5, max: 1.5, step: 0.1 },
  { key: 'contrast', label: '对比度', min: -40, max: 40, step: 1 },
  { key: 'highlights', label: '高光', min: -40, max: 40, step: 1 },
  { key: 'shadows', label: '阴影', min: -40, max: 40, step: 1 },
  { key: 'temperature', label: '色温', min: -40, max: 40, step: 1 },
  { key: 'saturation', label: '饱和度', min: -60, max: 60, step: 1 },
  { key: 'fade', label: '褪色 (哑光)', min: 0, max: 40, step: 1 },
];

const BASE_LOOKS: CreativeLookRecipe['baseLook'][] = [
  'FL',
  'IN',
  'SH',
  'PT',
  'NT',
  'ST',
  'VV',
  'VV2',
  'BW',
  'SE',
];

export function LutLabView({
  luts,
  lutSlots,
  media,
  creativeLooks,
  resolveCubeLut,
  onAddCustomLut,
  onDeleteCustomLut,
  onAssignSlot,
  onExportCubeFile,
  onAddCreativeLook,
  onDeleteCreativeLook,
  onNotify,
}: LutLabViewProps) {
  const cubeInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<'studio' | 'slots' | 'looks'>('studio');
  const [selectedLutId, setSelectedLutId] = useState<string>(luts[0]?.id ?? '');
  const [previewMediaId, setPreviewMediaId] = useState<string>(media[0]?.id ?? '');
  const [intensity, setIntensity] = useState(100);
  const [splitRatio, setSplitRatio] = useState(0.45);
  const [grade, setGrade] = useState<LutGradeParams>(DEFAULT_GRADE_PARAMS);
  const [newLutName, setNewLutName] = useState('');
  const [exportSize, setExportSize] = useState<17 | 33>(33);
  const [importError, setImportError] = useState<string | null>(null);
  const [targetSlot, setTargetSlot] = useState<number>(3);
  const [copiedPath, setCopiedPath] = useState(false);

  // Creative Look form state
  const [lookName, setLookName] = useState('');
  const [lookBase, setLookBase] = useState<CreativeLookRecipe['baseLook']>('FL');
  const [lookContrast, setLookContrast] = useState(-1);
  const [lookHighlights, setLookHighlights] = useState(-4);
  const [lookShadows, setLookShadows] = useState(3);
  const [lookFade, setLookFade] = useState(2);
  const [lookSat, setLookSat] = useState(-1);

  const previewMedia = media.find((m) => m.id === previewMediaId) ?? media[0];
  const baseCube = useMemo(() => resolveCubeLut(selectedLutId), [selectedLutId, resolveCubeLut]);

  const hasGradeTweaks = useMemo(
    () => Object.values(grade).some((v) => v !== 0),
    [grade]
  );

  const liveCube = useMemo(() => {
    if (!hasGradeTweaks) return baseCube;
    const baseName = luts.find((l) => l.id === selectedLutId)?.name ?? 'Custom';
    return bakeCombinedLut(`${baseName} Tuned`, baseCube, grade, 17);
  }, [baseCube, grade, hasGradeTweaks, luts, selectedLutId]);

  const handleImportCube = async (file: File) => {
    setImportError(null);
    try {
      const text = await file.text();
      const fallback = file.name.replace(/\.cube$/i, '').trim() || '导入的 LUT';
      const parsed = parseCubeLut(text, fallback);
      // Store compact 17^3 or raw cube text if reasonable size for localStorage
      const storableCube = text.length < 420_000 ? text : serializeCubeLut(bakeCombinedLut(parsed.title, parsed, DEFAULT_GRADE_PARAMS, 17));
      const newItem: LutItem = {
        id: `lut-user-${Date.now()}`,
        name: parsed.title,
        category: '自定义',
        description: `导入自 ${file.name}（原始维度 ${parsed.size}³）`,
        source: 'imported',
        size: parsed.size,
        cubeText: storableCube,
        createdAt: new Date().toISOString().slice(0, 10),
      };
      onAddCustomLut(newItem);
      setSelectedLutId(newItem.id);
      onNotify(`已成功解析并导入 .cube LUT：${parsed.title} (${parsed.size}³)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '无法解析此 .cube 文件。';
      setImportError(msg);
      onNotify(msg);
    }
  };

  const handleSaveCustomLut = () => {
    const trimmed = newLutName.trim();
    if (!trimmed) {
      onNotify('请先输入自定义 LUT 名称。');
      return;
    }
    const baked = bakeCombinedLut(trimmed, baseCube, grade, 17);
    const cubeText = serializeCubeLut(baked);
    const item: LutItem = {
      id: `lut-gen-${Date.now()}`,
      name: trimmed,
      category: '自定义',
      description: '基于实时调色参数烘焙生成的 3D LUT',
      source: 'generated',
      size: 17,
      cubeText,
      gradeParams: { ...grade },
      createdAt: new Date().toISOString().slice(0, 10),
    };
    onAddCustomLut(item);
    setSelectedLutId(item.id);
    setNewLutName('');
    setGrade(DEFAULT_GRADE_PARAMS);
    onNotify(`已保存自定义 LUT「${trimmed}」，可随时写入 α6700 槽位或导出 .cube。`);
  };

  const handleExportCurrent = () => {
    const selected = luts.find((l) => l.id === selectedLutId);
    const title = newLutName.trim() || selected?.name || 'AlphaLink6700_LUT';
    const exportCube = bakeCombinedLut(title, baseCube, grade, exportSize);
    const safeName = title.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_');
    onExportCubeFile(exportCube, `${safeName}_${exportSize}x.cube`);
  };

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(SONY_A6700_LUT_PATH);
    } catch {
      // Clipboard fallback ignored silently
    }
    setCopiedPath(true);
    onNotify(`已复制 α6700 SD 卡 LUT 目录：${SONY_A6700_LUT_PATH}`);
    window.setTimeout(() => setCopiedPath(false), 1800);
  };

  const handleCreateRecipe = () => {
    const name = lookName.trim();
    if (!name) {
      onNotify('请输入创意风格配方名称。');
      return;
    }
    onAddCreativeLook({
      id: `cl-${Date.now()}`,
      name,
      baseLook: lookBase,
      contrast: lookContrast,
      highlights: lookHighlights,
      shadows: lookShadows,
      fade: lookFade,
      saturation: lookSat,
      sharpness: 3,
      clarity: 0,
      notes: '自定义直出配方',
    });
    setLookName('');
    onNotify(`已保存创意风格配方：${name}`);
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub Navigation */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#15171B] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-lg font-semibold text-[#F1F2F4]">LUT 工坊与色彩管理</h1>
          <p className="mt-0.5 text-xs text-[#9DA3AE]">
            真实解析/生成标准 .cube 3D LUT，完整对应 α6700 机身 16 个 User LUT 槽位
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={cubeInputRef}
            type="file"
            accept=".cube,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportCube(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => cubeInputRef.current?.click()}
            className="flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#FF5B22] px-4 text-xs font-semibold text-white transition hover:bg-[#FF6E3B]"
          >
            <FileUp className="h-4 w-4" />
            导入 .cube LUT
          </button>
          <button
            type="button"
            onClick={handleCopyPath}
            className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1C1F25] px-3.5 text-xs font-medium text-[#C7CCD6] hover:bg-white/[0.1]"
          >
            {copiedPath ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            复制卡槽路径
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!isRunningInNativeApk()) {
                onNotify('在安卓 APK 中可授权读卡器 SD 卡根目录，直接写入 /PRIVATE/SONY/PRO/LUT/。');
                return;
              }
              try {
                const res = await authorizeSdCardLutFolder();
                if (res.authorized) onNotify('已授权 SD 卡 LUT 目录，后续导出将直写读卡器！');
              } catch (e) {
                onNotify(e instanceof Error ? e.message : '已取消 SD 卡授权');
              }
            }}
            className="flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1C1F25] px-3.5 text-xs font-medium text-[#C7CCD6] hover:bg-white/[0.1]"
          >
            授权 SD 目录
          </button>
        </div>
      </div>

      {importError && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          导入失败：{importError}
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="flex w-fit items-center gap-1 rounded-xl bg-[#15171B] p-1">
        {[
          { id: 'studio' as const, label: '调色预览与导出' },
          { id: 'slots' as const, label: `机身 16 槽位 (${lutSlots.filter((s) => s.lutId).length}/16)` },
          { id: 'looks' as const, label: `创意风格配方 (${creativeLooks.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`min-h-[38px] whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition ${
              subTab === t.id ? 'bg-[#1C1F25] text-white' : 'text-[#9DA3AE] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Studio Tab */}
      {subTab === 'studio' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Preview Column */}
          <div className="space-y-4 lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#090A0C]">
              {previewMedia ? (
                <CameraCanvas
                  src={previewMedia.src}
                  alt={`LUT 调色预览：${previewMedia.filename}`}
                  lut={liveCube}
                  lutIntensity={intensity / 100}
                  splitRatio={splitRatio}
                  maxWidth={880}
                  dataTestId="lut-preview-canvas"
                  className="aspect-[4/3] w-full"
                />
              ) : (
                <div className="flex h-64 items-center justify-center text-sm text-[#9DA3AE]">
                  暂无预览图
                </div>
              )}
            </div>

            {/* Preview Controls */}
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/[0.08] bg-[#15171B] p-4 sm:grid-cols-2">
              <label className="flex items-center gap-3 text-xs text-[#C7CCD6]">
                <span className="w-16 shrink-0 text-[#9DA3AE]">应用强度</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={intensity}
                  onChange={(e) => setIntensity(Number(e.target.value))}
                  className="dial-slider flex-1"
                />
                <span className="font-mono-num w-9 text-right">{intensity}%</span>
              </label>

              <label className="flex items-center gap-3 text-xs text-[#C7CCD6]">
                <span className="w-16 shrink-0 text-[#9DA3AE]">前后对比</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(splitRatio * 100)}
                  onChange={(e) => setSplitRatio(Number(e.target.value) / 100)}
                  className="dial-slider flex-1"
                />
                <span className="font-mono-num w-9 text-right">{Math.round(splitRatio * 100)}%</span>
              </label>
            </div>

            {/* Sample Photo Strip */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {media.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPreviewMediaId(m.id)}
                  className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-xl border transition ${
                    previewMedia?.id === m.id
                      ? 'border-[#FF5B22] ring-1 ring-[#FF5B22]'
                      : 'border-white/[0.1] opacity-75 hover:opacity-100'
                  }`}
                  aria-label={`切换到样本 ${m.filename}`}
                >
                  <img
                    src={m.thumbnailSrc}
                    alt={m.filename}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>

            {/* LUT Library Selector Grid */}
            <div className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#F1F2F4]">LUT 预设与自定义库 ({luts.length})</h2>
                <span className="text-xs text-[#9DA3AE]">点击即可实时套用</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {luts.map((item) => {
                  const active = item.id === selectedLutId;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition ${
                        active
                          ? 'border-[#FF5B22]/70 bg-[#FF5B22]/12 text-white'
                          : 'border-white/[0.06] bg-[#1C1F25] text-[#C7CCD6] hover:border-white/[0.15]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedLutId(item.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium">{item.name}</p>
                        <p className="mt-0.5 truncate text-[11px] text-[#9DA3AE]">
                          {item.category} · {item.size}³ · {item.source === 'builtin' ? '内置' : item.source === 'imported' ? '已导入' : '自建'}
                        </p>
                      </button>
                      {item.source !== 'builtin' && (
                        <button
                          type="button"
                          aria-label={`删除 LUT ${item.name}`}
                          onClick={() => {
                            onDeleteCustomLut(item.id);
                            if (selectedLutId === item.id) {
                              setSelectedLutId(luts[0]?.id ?? '');
                            }
                          }}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9DA3AE] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Grading & Export Controls */}
          <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-[#F1F2F4]">微调并烘焙 .cube</h2>
                <p className="mt-0.5 text-xs text-[#9DA3AE]">叠加调节后可直接生成 α6700 兼容 LUT</p>
              </div>
              <button
                type="button"
                onClick={() => setGrade(DEFAULT_GRADE_PARAMS)}
                className="flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs text-[#9DA3AE] hover:bg-white/[0.08] hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </button>
            </div>

            <div className="space-y-3.5">
              {GRADE_CONTROLS.map((ctrl) => (
                <label key={ctrl.key} className="block">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-[#C7CCD6]">{ctrl.label}</span>
                    <span className="font-mono-num text-[#9DA3AE]">
                      {grade[ctrl.key] > 0 ? `+${grade[ctrl.key]}` : grade[ctrl.key]}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={grade[ctrl.key]}
                    onChange={(e) =>
                      setGrade((prev) => ({ ...prev, [ctrl.key]: Number(e.target.value) }))
                    }
                    className="dial-slider w-full"
                  />
                </label>
              ))}
            </div>

            {/* Save to Library */}
            <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
              <label className="block">
                <span className="text-xs text-[#9DA3AE]">新 LUT 名称（保存至库或导出）</span>
                <input
                  type="text"
                  value={newLutName}
                  onChange={(e) => setNewLutName(e.target.value)}
                  placeholder="例如：秋日富士暖调"
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                />
              </label>

              <button
                type="button"
                onClick={handleSaveCustomLut}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1C1F25] text-sm font-medium text-[#F1F2F4] transition hover:bg-white/[0.1]"
              >
                <Save className="h-4 w-4 text-[#FF5B22]" />
                保存为自定义 LUT
              </button>
            </div>

            {/* Assign to α6700 Slot */}
            <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
              <div className="flex gap-2">
                <select
                  aria-label="选择目标 User LUT 槽位"
                  value={targetSlot}
                  onChange={(e) => setTargetSlot(Number(e.target.value))}
                  className="min-h-[42px] flex-1 rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                >
                  {lutSlots.map((s) => (
                    <option key={s.slot} value={s.slot}>
                      机身槽位 User {s.slot}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onAssignSlot(targetSlot, selectedLutId)}
                  className="min-h-[42px] whitespace-nowrap rounded-xl bg-[#1C1F25] px-4 text-xs font-medium text-white hover:bg-white/[0.1]"
                >
                  写入槽位
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="选择导出 .cube 维度"
                  value={exportSize}
                  onChange={(e) => setExportSize(Number(e.target.value) as 17 | 33)}
                  className="font-mono-num min-h-[46px] rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                >
                  <option value={17}>17³ (轻量)</option>
                  <option value={33}>33³ (α6700 推荐)</option>
                </select>
                <button
                  type="button"
                  onClick={handleExportCurrent}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#FF5B22] px-4 text-sm font-semibold text-white transition hover:bg-[#FF6E3B]"
                >
                  <Download className="h-4 w-4" />
                  导出 .cube 文件
                </button>
              </div>

              <p className="font-mono-num text-[11px] leading-relaxed text-[#9DA3AE]">
                α6700 机身读取路径：{SONY_A6700_LUT_PATH}（菜单 → 曝光/颜色 → 颜色/色调 → 管理用户 LUT）
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 16 User LUT Slots Tab */}
      {subTab === 'slots' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-4 text-xs text-[#C7CCD6]">
            索尼 α6700 (ILCE-6700) 机身最多支持 <span className="font-mono-num font-semibold text-white">16</span> 个 User LUT 槽位（User1–User16）。在此统一编排槽位映射后，点击右上角「导出」即可拷贝至 SD 卡根目录 <span className="font-mono-num text-[#FF5B22]">{SONY_A6700_LUT_PATH}</span>。
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {lutSlots.map((slot) => {
              const assigned = slot.lutId ? luts.find((l) => l.id === slot.lutId) ?? null : null;
              return (
                <div
                  key={slot.slot}
                  className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#15171B] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num text-xs font-semibold text-[#FF5B22]">
                      User {slot.slot}
                    </span>
                    {assigned && (
                      <button
                        type="button"
                        onClick={() => onAssignSlot(slot.slot, null)}
                        className="text-[11px] text-[#9DA3AE] hover:text-red-400"
                      >
                        清空
                      </button>
                    )}
                  </div>

                  <p className="mt-2 truncate text-sm font-medium text-[#F1F2F4]">
                    {assigned ? assigned.name : '空槽位'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#9DA3AE]">
                    {assigned ? `${assigned.category} · ${assigned.size}³` : '尚未指定 .cube LUT'}
                  </p>

                  <select
                    aria-label={`设置 User ${slot.slot} 槽位 LUT`}
                    value={slot.lutId ?? ''}
                    onChange={(e) => onAssignSlot(slot.slot, e.target.value || null)}
                    className="mt-3 min-h-[38px] w-full rounded-lg border border-white/[0.1] bg-[#0C0D0F] px-2.5 text-xs text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                  >
                    <option value="">（留空）</option>
                    {luts.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Creative Look Recipes Tab (超出原版的功能：直出配方本) */}
      {subTab === 'looks' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8">
            {creativeLooks.map((recipe) => (
              <article
                key={recipe.id}
                className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#15171B] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono-num text-xs text-[#FF5B22]">基准：{recipe.baseLook}</p>
                      <h3 className="mt-0.5 font-display text-base font-semibold text-[#F1F2F4]">
                        {recipe.name}
                      </h3>
                    </div>
                    {!recipe.id.startsWith('cl-kodak') &&
                      !recipe.id.startsWith('cl-cinema') &&
                      !recipe.id.startsWith('cl-airy') &&
                      !recipe.id.startsWith('cl-noir') && (
                        <button
                          type="button"
                          onClick={() => onDeleteCreativeLook(recipe.id)}
                          aria-label={`删除配方 ${recipe.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9DA3AE] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                  </div>
                  <p className="mt-1.5 text-xs text-[#9DA3AE]">{recipe.notes}</p>

                  <dl className="font-mono-num mt-4 grid grid-cols-3 gap-2 border-t border-white/[0.07] pt-3 text-xs">
                    <div>
                      <dt className="text-[#6B7280]">对比度</dt>
                      <dd className="text-[#F1F2F4]">{recipe.contrast > 0 ? `+${recipe.contrast}` : recipe.contrast}</dd>
                    </div>
                    <div>
                      <dt className="text-[#6B7280]">高光</dt>
                      <dd className="text-[#F1F2F4]">{recipe.highlights > 0 ? `+${recipe.highlights}` : recipe.highlights}</dd>
                    </div>
                    <div>
                      <dt className="text-[#6B7280]">阴影</dt>
                      <dd className="text-[#F1F2F4]">{recipe.shadows > 0 ? `+${recipe.shadows}` : recipe.shadows}</dd>
                    </div>
                    <div>
                      <dt className="text-[#6B7280]">褪色</dt>
                      <dd className="text-[#F1F2F4]">{recipe.fade}</dd>
                    </div>
                    <div>
                      <dt className="text-[#6B7280]">饱和度</dt>
                      <dd className="text-[#F1F2F4]">{recipe.saturation > 0 ? `+${recipe.saturation}` : recipe.saturation}</dd>
                    </div>
                    <div>
                      <dt className="text-[#6B7280]">锐度</dt>
                      <dd className="text-[#F1F2F4]">{recipe.sharpness}</dd>
                    </div>
                  </dl>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    const sheet = `${recipe.name} (${recipe.baseLook}) | 对比 ${recipe.contrast} / 高光 ${recipe.highlights} / 阴影 ${recipe.shadows} / 褪色 ${recipe.fade} / 饱和 ${recipe.saturation} / 锐度 ${recipe.sharpness}`;
                    try {
                      await navigator.clipboard.writeText(sheet);
                    } catch {
                      // ignore
                    }
                    onNotify(`已复制配方参数：${recipe.name}`);
                  }}
                  className="mt-4 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#1C1F25] text-xs font-medium text-[#C7CCD6] hover:bg-white/[0.1]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制参数表
                </button>
              </article>
            ))}
          </div>

          <div className="h-fit rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 lg:col-span-4">
            <h2 className="font-display text-base font-semibold text-[#F1F2F4]">新增创意风格配方</h2>
            <p className="mt-0.5 text-xs text-[#9DA3AE]">记录你的 α6700 直出参数，随时对照调机</p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="text-xs text-[#9DA3AE]">配方名称</span>
                <input
                  type="text"
                  value={lookName}
                  onChange={(e) => setLookName(e.target.value)}
                  placeholder="例如：黄昏港口 FL"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs text-[#9DA3AE]">基础风格</span>
                <select
                  value={lookBase}
                  onChange={(e) => setLookBase(e.target.value as CreativeLookRecipe['baseLook'])}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                >
                  {BASE_LOOKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>

              {[
                { label: '对比度', val: lookContrast, set: setLookContrast, min: -9, max: 9 },
                { label: '高光', val: lookHighlights, set: setLookHighlights, min: -9, max: 9 },
                { label: '阴影', val: lookShadows, set: setLookShadows, min: -9, max: 9 },
                { label: '褪色', val: lookFade, set: setLookFade, min: 0, max: 9 },
                { label: '饱和度', val: lookSat, set: setLookSat, min: -9, max: 9 },
              ].map((s) => (
                <label key={s.label} className="block">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-[#C7CCD6]">{s.label}</span>
                    <span className="font-mono-num text-[#9DA3AE]">{s.val > 0 ? `+${s.val}` : s.val}</span>
                  </div>
                  <input
                    type="range"
                    min={s.min}
                    max={s.max}
                    value={s.val}
                    onChange={(e) => s.set(Number(e.target.value))}
                    className="dial-slider w-full"
                  />
                </label>
              ))}

              <button
                type="button"
                onClick={handleCreateRecipe}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#FF5B22] text-sm font-semibold text-white hover:bg-[#FF6E3B]"
              >
                <Plus className="h-4 w-4" />
                保存配方
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
