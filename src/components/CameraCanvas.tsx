import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyChannelView,
  applyFalseColor,
  applyFocusPeaking,
  applyLutToImageData,
  applyZebraOverlay,
  computeHistogram,
  computeVectorscope,
  computeWaveform,
  type HistogramData,
  type VectorscopeData,
  type WaveformData,
} from '../lib/cubeLut';
import type { CubeLutData, PeakingColor } from '../types/camera';

export interface ScopePayload {
  histogram: HistogramData;
  waveform: WaveformData;
  vectorscope: VectorscopeData;
}

interface CameraCanvasProps {
  src: string;
  videoStream?: MediaStream | null;
  alt: string;
  lut?: CubeLutData | null;
  lutIntensity?: number;
  splitRatio?: number;
  zebraEnabled?: boolean;
  zebraIre?: number;
  peakingEnabled?: boolean;
  peakingColor?: PeakingColor;
  falseColorEnabled?: boolean;
  channelMode?: 'normal' | 'mono' | 'blue-only';
  anamorphicScale?: number; // 1, 1.33, 1.5, 1.6, 2
  flipH?: boolean;
  flipV?: boolean;
  maxWidth?: number;
  className?: string;
  dataTestId?: string;
  onHistogram?: (hist: HistogramData) => void;
  onScopes?: (scopes: ScopePayload) => void;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
  children?: React.ReactNode;
}

export function CameraCanvas({
  src,
  videoStream = null,
  alt,
  lut = null,
  lutIntensity = 1,
  splitRatio = 0,
  zebraEnabled = false,
  zebraIre = 80,
  peakingEnabled = false,
  peakingColor = 'red',
  falseColorEnabled = false,
  channelMode = 'normal',
  anamorphicScale = 1,
  flipH = false,
  flipV = false,
  maxWidth = 880,
  className = '',
  dataTestId = 'camera-canvas',
  onHistogram,
  onScopes,
  onCanvasReady,
  children,
}: CameraCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string>('');
  const [loadError, setLoadError] = useState<boolean>(false);

  const onHistRef = useRef(onHistogram);
  onHistRef.current = onHistogram;
  const onScopesRef = useRef(onScopes);
  onScopesRef.current = onScopes;
  const onReadyRef = useRef(onCanvasReady);
  onReadyRef.current = onCanvasReady;

  const lutSignature = useMemo(() => {
    if (!lut) return 'none';
    return `${lut.title}-${lut.size}-${lut.data[0]?.toFixed(4)}-${lut.data[lut.data.length - 1]?.toFixed(4)}`;
  }, [lut]);

  // Helper to process a drawn canvas frame with LUT, channels, scopes, and exposure assists
  const processCurrentFrame = (ctx: CanvasRenderingContext2D, w: number, h: number, includeScopes: boolean) => {
    if (
      !lut &&
      channelMode === 'normal' &&
      !zebraEnabled &&
      !peakingEnabled &&
      !falseColorEnabled &&
      !onHistRef.current &&
      !(includeScopes && onScopesRef.current)
    ) {
      return;
    }

    try {
      const frame = ctx.getImageData(0, 0, w, h);
      const { data } = frame;

      if (lut && lutIntensity > 0) {
        applyLutToImageData(data, w, lut, lutIntensity, splitRatio);
      }

      if (onHistRef.current) {
        onHistRef.current(computeHistogram(data, 64));
      }

      if (includeScopes && onScopesRef.current) {
        onScopesRef.current({
          histogram: computeHistogram(data, 64),
          waveform: computeWaveform(data, w, h, 64, 32),
          vectorscope: computeVectorscope(data, 48),
        });
      }

      if (channelMode !== 'normal') {
        applyChannelView(data, channelMode);
      }

      if (falseColorEnabled) {
        applyFalseColor(data);
      } else {
        if (zebraEnabled) {
          applyZebraOverlay(data, w, zebraIre);
        }
        if (peakingEnabled) {
          applyFocusPeaking(data, w, h, peakingColor, 235);
        }
      }

      ctx.putImageData(frame, 0, 0);
    } catch {
      // Ignore tainted canvas gracefully
    }
  };

  // Load static image whenever not streaming live UVC/camera video
  useEffect(() => {
    if (videoStream) return;
    let active = true;
    setLoadError(false);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (!active) return;
      imgRef.current = img;
      setLoadedSrc(src);
    };
    img.onerror = () => {
      if (!active) return;
      setLoadError(true);
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src, videoStream]);

  // Render static image on demand
  useEffect(() => {
    if (videoStream) return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || loadedSrc !== src) return;

    const naturalW = img.naturalWidth || 960;
    const naturalH = img.naturalHeight || 720;
    const scale = Math.min(1, maxWidth / naturalW);
    const w = Math.max(2, Math.round(naturalW * scale));
    const h = Math.max(2, Math.round(naturalH * scale));

    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(img, 0, 0, w, h);
    processCurrentFrame(ctx, w, h, true);

    if (onReadyRef.current) onReadyRef.current(canvas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    videoStream,
    loadedSrc,
    src,
    lut,
    lutSignature,
    lutIntensity,
    splitRatio,
    zebraEnabled,
    zebraIre,
    peakingEnabled,
    peakingColor,
    falseColorEnabled,
    channelMode,
    maxWidth,
  ]);

  // Render live UVC capture card / camera stream when connected
  useEffect(() => {
    if (!videoStream) return undefined;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return undefined;

    video.srcObject = videoStream;
    video.play().catch(() => {});

    let rafId = 0;
    let frameCount = 0;
    let cancelled = false;

    const drawLoop = () => {
      if (cancelled) return;
      if (video.readyState >= 2) {
        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 480;
        const scale = Math.min(1, 640 / vw);
        const w = Math.max(2, Math.round(vw * scale));
        const h = Math.max(2, Math.round(vh * scale));
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          frameCount += 1;
          processCurrentFrame(ctx, w, h, frameCount % 4 === 0);
          if (onReadyRef.current) onReadyRef.current(canvas);
        }
      }
      rafId = window.requestAnimationFrame(drawLoop);
    };

    rafId = window.requestAnimationFrame(drawLoop);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      video.srcObject = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    videoStream,
    lut,
    lutSignature,
    lutIntensity,
    splitRatio,
    zebraEnabled,
    zebraIre,
    peakingEnabled,
    peakingColor,
    falseColorEnabled,
    channelMode,
  ]);

  const transformStyle: React.CSSProperties | undefined =
    anamorphicScale !== 1 || flipH || flipV
      ? {
          transform: `scale(${flipH ? -1 : 1}, ${flipV ? -1 / anamorphicScale : 1 / anamorphicScale})`,
        }
      : undefined;

  return (
    <div className={`relative overflow-hidden bg-[#090A0C] ${className}`}>
      <video ref={videoRef} playsInline muted className="hidden" aria-hidden="true" />

      {loadError && !videoStream ? (
        <div className="flex h-full min-h-[220px] w-full flex-col items-center justify-center bg-gradient-to-br from-[#15171B] to-[#0C0D0F] p-6 text-center text-sm text-[#9DA3AE]">
          <span>图像预览加载失败</span>
          <span className="mt-1 text-xs text-[#6B7280]">{alt}</span>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={alt}
          data-testid={dataTestId}
          style={transformStyle}
          className="block h-full w-full object-contain transition-transform duration-200"
        />
      )}

      {splitRatio > 0 && splitRatio < 1 && (
        <>
          <div
            className="pointer-events-none absolute inset-y-0 w-px bg-white/85 shadow-[0_0_8px_rgba(0,0,0,0.85)]"
            style={{ left: `${splitRatio * 100}%` }}
          />
          <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white/90 backdrop-blur-sm">
            原图
          </span>
          <span className="pointer-events-none absolute right-3 top-3 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
            套用 LUT
          </span>
        </>
      )}

      {children}
    </div>
  );
}
