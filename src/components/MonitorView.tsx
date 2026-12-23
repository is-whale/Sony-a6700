import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Grid3X3,
  Activity,
  Focus,
  Sun,
  Layers,
  RefreshCcw,
  Square,
  Circle,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Video,
  VideoOff,
  Compass,
  MoveHorizontal,
} from 'lucide-react';
import {
  APERTURE_OPTIONS,
  EV_OPTIONS,
  ISO_OPTIONS,
  SAMPLE_QINHUAI_IMG,
  SAMPLE_WUTONG_IMG,
  SAMPLE_XUANWU_IMG,
  SAMPLE_ZIJIN_IMG,
  SHUTTER_OPTIONS,
  WB_OPTIONS,
} from '../lib/seedData';
import { applyLutToImageData } from '../lib/cubeLut';
import { formatTimecode, recommendedShutterForFps } from '../lib/optics';
import { triggerNativeBleRecord, triggerNativeBleShutter } from '../lib/nativeBridge';
import type {
  CameraExposureState,
  CubeLutData,
  FocusMode,
  FrameGuide,
  GridOverlay,
  LutItem,
  PeakingColor,
  ShootMode,
  UserLutSlot,
} from '../types/camera';
import { CameraCanvas, type ScopePayload } from './CameraCanvas';
import { ScopesPanel, type ScopeMode } from './ScopesPanel';

interface MonitorViewProps {
  exposure: CameraExposureState;
  luts: LutItem[];
  lutSlots: UserLutSlot[];
  resolveCubeLut: (lutId: string | null) => CubeLutData | null;
  batteryPercent: number;
  remainingShots: number;
  onUpdateExposure: (patch: Partial<CameraExposureState>) => void;
  onCaptureShot: (dataUrl: string, lutId: string | null) => void;
  onNotify: (msg: string) => void;
}

const VIEWFINDER_SCENES = [
  { id: 'qinhuai', label: '秦淮夜色', src: SAMPLE_QINHUAI_IMG },
  { id: 'zijin', label: '紫金晨雾', src: SAMPLE_ZIJIN_IMG },
  { id: 'xuanwu', label: '玄武紫峰', src: SAMPLE_XUANWU_IMG },
  { id: 'wutong', label: '梧桐大道', src: SAMPLE_WUTONG_IMG },
];

const SHOOT_MODES: ShootMode[] = ['M', 'A', 'S', 'P', 'MOVIE', 'S&Q'];
const FOCUS_MODES: FocusMode[] = ['AF-C', 'AF-S', 'DMF', 'MF'];
const ANAMORPHIC_OPTIONS = [1, 1.33, 1.5, 1.6, 2.0];

export function MonitorView({
  exposure,
  luts,
  lutSlots,
  resolveCubeLut,
  batteryPercent,
  remainingShots,
  onUpdateExposure,
  onCaptureShot,
  onNotify,
}: MonitorViewProps) {
  const [sceneIdx, setSceneIdx] = useState(0);
  const [grid, setGrid] = useState<GridOverlay>('thirds');
  const [frameGuide, setFrameGuide] = useState<FrameGuide>('off');
  const [showScopes, setShowScopes] = useState(true);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('waveform');
  const [scopes, setScopes] = useState<ScopePayload | null>(null);
  const [zebra, setZebra] = useState(false);
  const [zebraIre, setZebraIre] = useState(80);
  const [peaking, setPeaking] = useState(false);
  const [peakingColor, setPeakingColor] = useState<PeakingColor>('red');
  const [falseColor, setFalseColor] = useState(false);
  const [channelMode, setChannelMode] = useState<'normal' | 'mono' | 'blue-only'>('normal');
  const [anamorphicScale, setAnamorphicScale] = useState<number>(1);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [showLevel, setShowLevel] = useState(false);
  const [rollDeg, setRollDeg] = useState(0);
  const [lutEnabled, setLutEnabled] = useState(true);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>({ x: 50, y: 46 });
  const [focusLocked, setFocusLocked] = useState(true);
  const [focusA, setFocusA] = useState<{ x: number; y: number } | null>({ x: 32, y: 48 });
  const [focusB, setFocusB] = useState<{ x: number; y: number } | null>({ x: 70, y: 44 });
  const [pullDurationMs, setPullDurationMs] = useState<number>(1200);
  const [videoFps, setVideoFps] = useState<number>(24);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null);
  const lastCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const currentScene = VIEWFINDER_SCENES[sceneIdx];
  const activeSlotObj = lutSlots.find((s) => s.slot === exposure.activeSlot);
  const activeLutItem = activeSlotObj?.lutId
    ? luts.find((l) => l.id === activeSlotObj.lutId) ?? null
    : null;
  const activeCube = useMemo(() => {
    if (!lutEnabled || !activeLutItem) return null;
    return resolveCubeLut(activeLutItem.id);
  }, [lutEnabled, activeLutItem, resolveCubeLut]);

  // Stop live media stream on unmount
  useEffect(() => {
    return () => {
      if (videoStream) {
        videoStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [videoStream]);

  // Real Android DeviceOrientation listener when electronic level is enabled
  useEffect(() => {
    if (!showLevel) return undefined;
    const onOrient = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number' && Number.isFinite(e.gamma)) {
        setRollDeg(Math.max(-45, Math.min(45, Number(e.gamma.toFixed(1)))));
      }
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [showLevel]);

  useEffect(() => {
    if (!isRecording) return undefined;
    const timer = window.setInterval(() => {
      setRecSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const handleToggleUvcInput = async () => {
    if (videoStream) {
      videoStream.getTracks().forEach((t) => t.stop());
      setVideoStream(null);
      onNotify('已断开实时视频输入，切回示例场景。');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('当前浏览器不支持 getUserMedia 实时视频接入。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      setVideoStream(stream);
      onNotify('已接入实时视频流（若插入 USB-C UVC HDMI 采集卡，可直接在浏览器中选择其画面）。');
    } catch {
      onNotify('未授权摄像头或未检测到采集卡设备，继续保持演示监看画面。');
    }
  };

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(8, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    setFocusPoint({ x, y });
    setFocusLocked(false);
    window.setTimeout(() => setFocusLocked(true), 240);
  };

  const handleFocusPull = (target: 'A' | 'B') => {
    const pt = target === 'A' ? focusA : focusB;
    if (!pt) return;
    setFocusLocked(false);
    setFocusPoint(pt);
    window.setTimeout(() => setFocusLocked(true), pullDurationMs);
    onNotify(`A-B 拉焦已平滑切换至点 ${target}（${(pullDurationMs / 1000).toFixed(1)}s）`);
  };

  const handleShutter = () => {
    if (exposure.mode === 'MOVIE' || exposure.mode === 'S&Q') {
      void triggerNativeBleRecord();
      if (isRecording) {
        setIsRecording(false);
        onNotify(`已停止录制，时长 ${formatTimecode(recSec)}（已写入 SD1）`);
        setRecSec(0);
      } else {
        setRecSec(0);
        setIsRecording(true);
        onNotify(`开始录制 XAVC HS 4K ${videoFps}p 10-bit 4:2:2`);
      }
      return;
    }

    void triggerNativeBleShutter();
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 160);

    // If streaming live UVC/webcam, snapshot directly; otherwise render clean image (LUT only)
    if (videoStream && lastCanvasRef.current) {
      try {
        onCaptureShot(lastCanvasRef.current.toDataURL('image/jpeg', 0.9), lutEnabled ? activeLutItem?.id ?? null : null);
        return;
      } catch {
        // fallback below
      }
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const off = document.createElement('canvas');
        const scale = Math.min(1, 1080 / (img.naturalWidth || 1080));
        off.width = Math.max(2, Math.round((img.naturalWidth || 960) * scale));
        off.height = Math.max(2, Math.round((img.naturalHeight || 720) * scale));
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          onCaptureShot(currentScene.src, lutEnabled ? activeLutItem?.id ?? null : null);
          return;
        }
        ctx.drawImage(img, 0, 0, off.width, off.height);
        if (lutEnabled && activeCube) {
          const frame = ctx.getImageData(0, 0, off.width, off.height);
          applyLutToImageData(frame.data, off.width, activeCube, 1, 0);
          ctx.putImageData(frame, 0, 0);
        }
        onCaptureShot(off.toDataURL('image/jpeg', 0.9), lutEnabled ? activeLutItem?.id ?? null : null);
      } catch {
        onCaptureShot(currentScene.src, lutEnabled ? activeLutItem?.id ?? null : null);
      }
    };
    img.onerror = () => {
      onCaptureShot(currentScene.src, lutEnabled ? activeLutItem?.id ?? null : null);
    };
    img.src = currentScene.src;
  };

  const handleCenterFocus = () => {
    setFocusPoint({ x: 50, y: 50 });
    setFocusLocked(false);
    window.setTimeout(() => setFocusLocked(true), 220);
    onNotify('对焦点已回中');
  };

  const cycleGrid = () => {
    const order: GridOverlay[] = ['off', 'thirds', 'golden', 'diagonal', 'cinema239'];
    setGrid(order[(order.indexOf(grid) + 1) % order.length]);
  };

  const cycleChannel = () => {
    const order: Array<'normal' | 'mono' | 'blue-only'> = ['normal', 'mono', 'blue-only'];
    setChannelMode(order[(order.indexOf(channelMode) + 1) % order.length]);
  };

  const gridLabel: Record<GridOverlay, string> = {
    off: '网格关',
    thirds: '九宫格',
    golden: '黄金分割',
    diagonal: '对角线',
    cinema239: '宽银幕',
  };

  const channelLabel: Record<'normal' | 'mono' | 'blue-only', string> = {
    normal: '全彩',
    mono: '单色检视',
    'blue-only': '蓝通道',
  };

  const shutter180 = recommendedShutterForFps(videoFps, 180);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Main Viewfinder Column */}
      <div className="space-y-3 lg:col-span-8">
        <div
          className="relative overflow-hidden rounded-2xl border border-white/[0.1] bg-[#090A0C]"
          onClick={handleStageTap}
        >
          {/* Top Camera OSD Strip */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2.5 font-mono-num">
              <span className="rounded bg-[#FF5B22] px-1.5 py-0.5 text-[11px] font-semibold text-white">
                {exposure.mode}
              </span>
              <span className="text-white/95">{exposure.focusMode}</span>
              <span className="hidden text-white/75 sm:inline">{exposure.pictureProfile}</span>
              {videoStream && (
                <span className="rounded bg-emerald-600/90 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  UVC LIVE
                </span>
              )}
              {isRecording && (
                <span className="flex items-center gap-1.5 font-semibold text-red-400">
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                  REC {formatTimecode(recSec)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 font-mono-num text-[11px] text-white/90">
              {anamorphicScale > 1 && <span>{anamorphicScale}×</span>}
              <span>{lutEnabled && activeLutItem ? `LUT${exposure.activeSlot}` : 'LUT OFF'}</span>
              <span>{remainingShots} 张</span>
              <span>{batteryPercent}%</span>
            </div>
          </div>

          <CameraCanvas
            src={currentScene.src}
            videoStream={videoStream}
            alt={`实时取景监看画面：${currentScene.label}`}
            lut={activeCube}
            lutIntensity={1}
            zebraEnabled={zebra}
            zebraIre={zebraIre}
            peakingEnabled={peaking}
            peakingColor={peakingColor}
            falseColorEnabled={falseColor}
            channelMode={channelMode}
            anamorphicScale={anamorphicScale}
            flipH={flipH}
            flipV={flipV}
            maxWidth={900}
            dataTestId="monitor-canvas"
            className="aspect-[4/3] w-full cursor-crosshair select-none"
            onScopes={showScopes ? setScopes : undefined}
            onCanvasReady={(c) => {
              lastCanvasRef.current = c;
            }}
          >
            {/* Composition Grid Overlays */}
            {grid !== 'off' && (
              <svg
                viewBox="0 0 100 75"
                className="pointer-events-none absolute inset-0 h-full w-full"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {grid === 'thirds' && (
                  <>
                    <line x1="33.33" y1="0" x2="33.33" y2="75" stroke="rgba(255,255,255,0.28)" strokeWidth="0.25" />
                    <line x1="66.66" y1="0" x2="66.66" y2="75" stroke="rgba(255,255,255,0.28)" strokeWidth="0.25" />
                    <line x1="0" y1="25" x2="100" y2="25" stroke="rgba(255,255,255,0.28)" strokeWidth="0.25" />
                    <line x1="0" y1="50" x2="100" y2="50" stroke="rgba(255,255,255,0.28)" strokeWidth="0.25" />
                  </>
                )}
                {grid === 'golden' && (
                  <>
                    <line x1="38.2" y1="0" x2="38.2" y2="75" stroke="rgba(255,214,10,0.34)" strokeWidth="0.25" />
                    <line x1="61.8" y1="0" x2="61.8" y2="75" stroke="rgba(255,214,10,0.34)" strokeWidth="0.25" />
                    <line x1="0" y1="28.6" x2="100" y2="28.6" stroke="rgba(255,214,10,0.34)" strokeWidth="0.25" />
                    <line x1="0" y1="46.4" x2="100" y2="46.4" stroke="rgba(255,214,10,0.34)" strokeWidth="0.25" />
                  </>
                )}
                {grid === 'diagonal' && (
                  <>
                    <line x1="0" y1="0" x2="100" y2="75" stroke="rgba(255,255,255,0.26)" strokeWidth="0.25" />
                    <line x1="100" y1="0" x2="0" y2="75" stroke="rgba(255,255,255,0.26)" strokeWidth="0.25" />
                  </>
                )}
                {grid === 'cinema239' && (
                  <>
                    <rect x="0" y="0" width="100" height="16.5" fill="rgba(0,0,0,0.65)" />
                    <rect x="0" y="58.5" width="100" height="16.5" fill="rgba(0,0,0,0.65)" />
                  </>
                )}
              </svg>
            )}

            {/* Electronic Horizon Level */}
            {showLevel && (
              <div
                className="pointer-events-none absolute left-1/2 top-1/2 z-20 flex w-48 -translate-x-1/2 -translate-y-1/2 items-center justify-between"
                aria-label="电子水平仪"
              >
                <div
                  className={`h-0.5 flex-1 transition-transform ${
                    Math.abs(rollDeg) <= 1 ? 'bg-emerald-400' : 'bg-white/80'
                  }`}
                  style={{ transform: `rotate(${rollDeg}deg)` }}
                />
                <span className="font-mono-num mx-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white">
                  {rollDeg.toFixed(1)}°
                </span>
                <div
                  className={`h-0.5 flex-1 transition-transform ${
                    Math.abs(rollDeg) <= 1 ? 'bg-emerald-400' : 'bg-white/80'
                  }`}
                  style={{ transform: `rotate(${rollDeg}deg)` }}
                />
              </div>
            )}

            {/* Frame Guides */}
            {frameGuide === '9:16' && (
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[42%] -translate-x-1/2 border-x border-dashed border-[#FF5B22]/85" />
            )}
            {frameGuide === '4:5' && (
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[60%] -translate-x-1/2 border-x border-dashed border-[#FF5B22]/85" />
            )}
            {frameGuide === '1:1' && (
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[75%] -translate-x-1/2 border-x border-dashed border-[#FF5B22]/85" />
            )}
            {frameGuide === '16:9' && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[75%] -translate-y-1/2 border-y border-dashed border-[#FF5B22]/85" />
            )}
            {frameGuide === '2.39:1' && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[56%] -translate-y-1/2 border-y border-dashed border-[#FF5B22]/85" />
            )}

            {/* A-B Focus Marker Pins */}
            {focusA && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-black/65 px-1 text-[10px] font-semibold text-amber-300"
                style={{ left: `${focusA.x}%`, top: `${focusA.y}%` }}
                aria-hidden="true"
              >
                A
              </div>
            )}
            {focusB && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-black/65 px-1 text-[10px] font-semibold text-sky-300"
                style={{ left: `${focusB.x}%`, top: `${focusB.y}%` }}
                aria-hidden="true"
              >
                B
              </div>
            )}

            {/* Touch-to-Focus Reticle */}
            {focusPoint && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${focusPoint.x}%`,
                  top: `${focusPoint.y}%`,
                  transition: `left ${pullDurationMs * 0.65}ms cubic-bezier(0.22, 1, 0.36, 1), top ${pullDurationMs * 0.65}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                }}
                aria-hidden="true"
              >
                <div
                  className={`h-14 w-14 rounded-sm border-2 transition-colors ${
                    focusLocked ? 'border-emerald-400' : 'border-white'
                  }`}
                >
                  <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current opacity-80" />
                </div>
              </div>
            )}

            {shutterFlash && <div className="pointer-events-none absolute inset-0 z-30 bg-white/80" />}
          </CameraCanvas>

          {/* Bottom Exposure Telemetry Strip */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between bg-gradient-to-t from-black/85 to-transparent px-3.5 py-2.5 font-mono-num text-xs text-white">
            <div className="flex items-center gap-4">
              <span>{exposure.shutter}</span>
              <span>{exposure.aperture}</span>
              <span>EV {exposure.ev}</span>
              <span>ISO {exposure.iso}</span>
            </div>
            <span className="hidden text-white/80 sm:inline">WB {exposure.wb}</span>
          </div>
        </div>

        {/* Monitor+ Assist Toolbar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={handleToggleUvcInput}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              videoStream ? 'bg-emerald-600/25 text-emerald-300 ring-1 ring-emerald-500/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            {videoStream ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
            {videoStream ? '断开采集卡' : '接入采集卡/镜头'}
          </button>

          <button
            type="button"
            onClick={() => setShowScopes((v) => !v)}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              showScopes ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            示波器
          </button>

          <button
            type="button"
            onClick={() => setZebra((v) => !v)}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              zebra ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            斑马纹 {zebra ? `${zebraIre}%` : ''}
          </button>

          <button
            type="button"
            onClick={() => setPeaking((v) => !v)}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              peaking ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <Focus className="h-3.5 w-3.5" />
            峰值对焦
          </button>

          <button
            type="button"
            onClick={() => setFalseColor((v) => !v)}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              falseColor ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            假色
          </button>

          <button
            type="button"
            onClick={() => setLutEnabled((v) => !v)}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              lutEnabled ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            LUT 监看
          </button>

          <button
            type="button"
            onClick={cycleChannel}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              channelMode !== 'normal' ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            {channelLabel[channelMode]}
          </button>

          <button
            type="button"
            onClick={() => setShowLevel((v) => !v)}
            className={`flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
              showLevel ? 'bg-[#FF5B22]/20 text-[#FF5B22] ring-1 ring-[#FF5B22]/50' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            水平仪
          </button>

          <button
            type="button"
            onClick={() => setFlipH((v) => !v)}
            aria-label="水平镜像翻转"
            className={`flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs transition ${
              flipH ? 'bg-[#FF5B22]/20 text-[#FF5B22]' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setFlipV((v) => !v)}
            aria-label="垂直翻转"
            className={`flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs transition ${
              flipV ? 'bg-[#FF5B22]/20 text-[#FF5B22]' : 'bg-[#15171B] text-[#C7CCD6] hover:bg-white/[0.08]'
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={cycleGrid}
            className="flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#15171B] px-3 text-xs font-medium text-[#C7CCD6] transition hover:bg-white/[0.08]"
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            {gridLabel[grid]}
          </button>

          <button
            type="button"
            onClick={() => setSceneIdx((i) => (i + 1) % VIEWFINDER_SCENES.length)}
            className="flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#15171B] px-3 text-xs font-medium text-[#C7CCD6] transition hover:bg-white/[0.08]"
          >
            <RefreshCcw className="h-3.5 w-3.5" />
            {currentScene.label}
          </button>
        </div>

        {/* Pro Monitor+ Scopes Deck (Waveform / RGB Parade / Vectorscope / Histogram) */}
        {showScopes && (
          <ScopesPanel
            mode={scopeMode}
            histogram={scopes?.histogram ?? null}
            waveform={scopes?.waveform ?? null}
            vectorscope={scopes?.vectorscope ?? null}
            onChangeMode={setScopeMode}
          />
        )}

        {/* Conditional Zebra / Peaking / False Color Legend */}
        {(zebra || peaking || falseColor) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#15171B] px-4 py-2.5 text-xs text-[#C7CCD6]">
            {zebra && (
              <div className="flex items-center gap-2">
                <span>斑马纹阈值</span>
                {[70, 80, 90, 100].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setZebraIre(v)}
                    className={`font-mono-num min-h-[30px] rounded px-2 ${
                      zebraIre === v ? 'bg-[#FF5B22] text-white' : 'bg-[#1C1F25] text-[#9DA3AE]'
                    }`}
                  >
                    {v}%
                  </button>
                ))}
              </div>
            )}
            {peaking && (
              <div className="flex items-center gap-2">
                <span>峰值颜色</span>
                {(['red', 'yellow', 'cyan'] as PeakingColor[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setPeakingColor(c)}
                    className={`min-h-[30px] rounded px-2 ${
                      peakingColor === c ? 'bg-white text-[#0C0D0F] font-medium' : 'bg-[#1C1F25] text-[#9DA3AE]'
                    }`}
                  >
                    {c === 'red' ? '红' : c === 'yellow' ? '黄' : '青'}
                  </button>
                ))}
              </div>
            )}
            {falseColor && (
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span className="text-violet-400">紫：死黑</span>
                <span className="text-blue-400">蓝：暗部</span>
                <span className="text-emerald-400">绿：18%灰</span>
                <span className="text-pink-400">粉：肤色</span>
                <span className="text-yellow-400">黄：高亮</span>
                <span className="text-red-400">红：过曝</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Exposure, Cine & Focus-Pull Deck */}
      <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 lg:col-span-4">
        <div>
          <p className="text-xs text-[#9DA3AE]">拍摄模式</p>
          <div className="mt-2 grid grid-cols-6 gap-1 rounded-xl bg-[#0C0D0F] p-1">
            {SHOOT_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setIsRecording(false);
                  onUpdateExposure({ mode: m });
                }}
                className={`min-h-[36px] whitespace-nowrap rounded-lg text-xs font-semibold transition ${
                  exposure.mode === m ? 'bg-[#FF5B22] text-white' : 'text-[#9DA3AE] hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Exposure Parameters */}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs text-[#9DA3AE]">光圈</span>
            <select
              value={exposure.aperture}
              onChange={(e) => onUpdateExposure({ aperture: e.target.value })}
              className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
            >
              {APERTURE_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#9DA3AE]">快门</span>
            <select
              value={exposure.shutter}
              onChange={(e) => onUpdateExposure({ shutter: e.target.value })}
              className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
            >
              {SHUTTER_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#9DA3AE]">ISO</span>
            <select
              value={exposure.iso}
              onChange={(e) => onUpdateExposure({ iso: e.target.value })}
              className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
            >
              {ISO_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#9DA3AE]">曝光补偿 (EV)</span>
            <select
              value={exposure.ev}
              onChange={(e) => onUpdateExposure({ ev: e.target.value })}
              className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
            >
              {EV_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#9DA3AE]">白平衡</span>
            <select
              value={exposure.wb}
              onChange={(e) => onUpdateExposure({ wb: e.target.value })}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
            >
              {WB_OPTIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-[#9DA3AE]">对焦模式</span>
            <select
              value={exposure.focusMode}
              onChange={(e) => onUpdateExposure({ focusMode: e.target.value as FocusMode })}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
            >
              {FOCUS_MODES.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
        </div>

        {/* Cine Monitor+ Helpers: Anamorphic De-squeeze & 180° Shutter Angle */}
        <div className="space-y-3 border-t border-white/[0.07] pt-3.5">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="flex items-center gap-1 text-xs text-[#9DA3AE]">
                <MoveHorizontal className="h-3 w-3" />
                变形宽银幕反挤压
              </span>
              <select
                value={anamorphicScale}
                onChange={(e) => setAnamorphicScale(Number(e.target.value))}
                className="font-mono-num mt-1 min-h-[40px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
              >
                {ANAMORPHIC_OPTIONS.map((s) => (
                  <option key={s} value={s}>{s === 1 ? '1.0× (关闭)' : `${s}× 反挤压`}</option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#9DA3AE]">安全框参考线</span>
              <select
                value={frameGuide}
                onChange={(e) => setFrameGuide(e.target.value as FrameGuide)}
                className="mt-1 min-h-[40px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
              >
                <option value="off">关闭</option>
                <option value="16:9">16:9 横屏</option>
                <option value="9:16">9:16 竖屏</option>
                <option value="4:5">4:5 社媒</option>
                <option value="1:1">1:1 方形</option>
                <option value="2.39:1">2.39:1 宽银幕</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-[#0C0D0F] px-3 py-2 text-xs">
            <span className="text-[#9DA3AE]">180° 快门建议</span>
            <div className="flex items-center gap-2">
              <select
                aria-label="选择视频帧率"
                value={videoFps}
                onChange={(e) => setVideoFps(Number(e.target.value))}
                className="font-mono-num rounded bg-[#1C1F25] px-1.5 py-0.5 text-xs text-white"
              >
                <option value={24}>24p</option>
                <option value={30}>30p</option>
                <option value={60}>60p</option>
                <option value={120}>120p</option>
              </select>
              <span className="font-mono-num font-semibold text-[#FF5B22]">{shutter180}</span>
            </div>
          </div>

          {/* A-B Focus Pull Controls */}
          <div className="rounded-xl bg-[#0C0D0F] p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-[#9DA3AE]">A-B 点触控拉焦</span>
              <select
                aria-label="选择拉焦时长"
                value={pullDurationMs}
                onChange={(e) => setPullDurationMs(Number(e.target.value))}
                className="font-mono-num rounded bg-[#1C1F25] px-1.5 py-0.5 text-[11px] text-white"
              >
                <option value={500}>0.5s 快</option>
                <option value={1200}>1.2s 柔</option>
                <option value={2800}>2.8s 缓</option>
              </select>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (focusPoint) {
                    setFocusA(focusPoint);
                    onNotify('已将当前对焦点设为点 A');
                  }
                }}
                className="min-h-[34px] rounded-lg bg-[#1C1F25] text-[11px] text-amber-300 hover:bg-white/[0.1]"
              >
                设 A
              </button>
              <button
                type="button"
                onClick={() => handleFocusPull('A')}
                className="min-h-[34px] rounded-lg bg-amber-500/15 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25"
              >
                拉至 A
              </button>
              <button
                type="button"
                onClick={() => {
                  if (focusPoint) {
                    setFocusB(focusPoint);
                    onNotify('已将当前对焦点设为点 B');
                  }
                }}
                className="min-h-[34px] rounded-lg bg-[#1C1F25] text-[11px] text-sky-300 hover:bg-white/[0.1]"
              >
                设 B
              </button>
              <button
                type="button"
                onClick={() => handleFocusPull('B')}
                className="min-h-[34px] rounded-lg bg-sky-500/15 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
              >
                拉至 B
              </button>
            </div>
          </div>

          <label className="block">
            <span className="text-xs text-[#9DA3AE]">监看 User LUT 槽位</span>
            <select
              value={exposure.activeSlot}
              onChange={(e) => onUpdateExposure({ activeSlot: Number(e.target.value) })}
              className="mt-1 min-h-[40px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
            >
              {lutSlots.map((slot) => {
                const item = slot.lutId ? luts.find((l) => l.id === slot.lutId) : null;
                return (
                  <option key={slot.slot} value={slot.slot}>
                    User {slot.slot} — {item ? item.name : '空槽位'}
                  </option>
                );
              })}
            </select>
          </label>
        </div>

        {/* Shutter / Record CTA */}
        <div className="mt-auto flex items-center gap-3 border-t border-white/[0.07] pt-3.5">
          <button
            type="button"
            onClick={handleShutter}
            className={`flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white transition active:scale-[0.98] ${
              isRecording ? 'bg-red-600 hover:bg-red-500' : 'bg-[#FF5B22] hover:bg-[#FF6E3B]'
            }`}
          >
            {exposure.mode === 'MOVIE' || exposure.mode === 'S&Q' ? (
              isRecording ? (
                <>
                  <Square className="h-4 w-4 fill-current" />
                  停止录制 ({formatTimecode(recSec)})
                </>
              ) : (
                <>
                  <Circle className="h-4 w-4 fill-current" />
                  开始录像
                </>
              )
            ) : (
              <>
                <Camera className="h-4 w-4" />
                释放快门拍摄
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleCenterFocus}
            className="min-h-[50px] whitespace-nowrap rounded-2xl bg-[#1C1F25] px-4 text-xs font-medium text-[#C7CCD6] transition hover:bg-white/[0.1]"
          >
            回中对焦
          </button>
        </div>
      </div>
    </div>
  );
}
