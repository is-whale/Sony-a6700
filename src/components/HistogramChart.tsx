import type { HistogramData } from '../lib/cubeLut';

interface HistogramChartProps {
  data: HistogramData | null;
  compact?: boolean;
}

function buildPolyline(bins: Uint32Array, maxBin: number, w: number, h: number): string {
  const denom = Math.max(1, bins.length - 1);
  const pts: string[] = [`0,${h}`];
  for (let i = 0; i < bins.length; i += 1) {
    const x = (i / denom) * w;
    const y = h - Math.min(1, bins[i] / maxBin) * (h - 2);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  pts.push(`${w},${h}`);
  return pts.join(' ');
}

export function HistogramChart({ data, compact = false }: HistogramChartProps) {
  const w = compact ? 132 : 260;
  const h = compact ? 44 : 76;

  if (!data) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg bg-black/65 text-[11px] text-[#9DA3AE] ${
          compact ? 'h-[48px] w-[140px]' : 'h-[84px] w-full'
        }`}
      >
        等待直方图
      </div>
    );
  }

  return (
    <div
      className={`rounded-lg bg-black/70 p-1.5 backdrop-blur-sm ${
        compact ? 'w-[144px]' : 'w-full'
      }`}
      aria-label="实时 RGB 与亮度直方图"
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="block h-auto w-full"
        preserveAspectRatio="none"
        role="img"
        aria-label="直方图曲线"
      >
        {/* Subtle vertical exposure zone guides */}
        <line x1={w * 0.25} y1={0} x2={w * 0.25} y2={h} stroke="rgba(255,255,255,0.08)" />
        <line x1={w * 0.5} y1={0} x2={w * 0.5} y2={h} stroke="rgba(255,255,255,0.12)" />
        <line x1={w * 0.75} y1={0} x2={w * 0.75} y2={h} stroke="rgba(255,255,255,0.08)" />

        <polygon
          points={buildPolyline(data.r, data.maxBin, w, h)}
          fill="rgba(239,68,68,0.22)"
          stroke="rgba(248,113,113,0.75)"
          strokeWidth="1"
        />
        <polygon
          points={buildPolyline(data.g, data.maxBin, w, h)}
          fill="rgba(34,197,94,0.2)"
          stroke="rgba(74,222,128,0.72)"
          strokeWidth="1"
        />
        <polygon
          points={buildPolyline(data.b, data.maxBin, w, h)}
          fill="rgba(59,130,246,0.24)"
          stroke="rgba(96,165,250,0.78)"
          strokeWidth="1"
        />
        <polygon
          points={buildPolyline(data.luma, data.maxBin, w, h)}
          fill="rgba(241,242,244,0.18)"
          stroke="rgba(241,242,244,0.88)"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
