import { useEffect, useRef } from 'react';
import type { HistogramData, VectorscopeData, WaveformData } from '../lib/cubeLut';
import { HistogramChart } from './HistogramChart';

export type ScopeMode = 'histogram' | 'waveform' | 'parade' | 'vectorscope';

interface ScopesPanelProps {
  mode: ScopeMode;
  histogram: HistogramData | null;
  waveform: WaveformData | null;
  vectorscope: VectorscopeData | null;
  onChangeMode: (mode: ScopeMode) => void;
}

const SCOPE_TABS: Array<{ id: ScopeMode; label: string }> = [
  { id: 'histogram', label: '直方图' },
  { id: 'waveform', label: '波形图' },
  { id: 'parade', label: 'RGB分量' },
  { id: 'vectorscope', label: '矢量示波' },
];

export function ScopesPanel({
  mode,
  histogram,
  waveform,
  vectorscope,
  onChangeMode,
}: ScopesPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode === 'histogram') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#090A0C';
    ctx.fillRect(0, 0, w, h);

    if (mode === 'waveform' && waveform) {
      // IRE reference grid (0, 25, 50, 75, 100)
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      [0.25, 0.5, 0.75].forEach((p) => {
        const y = Math.round(h * (1 - p)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      });

      const { cols, rows, luma } = waveform;
      const cellW = w / cols;
      const cellH = h / rows;
      for (let cx = 0; cx < cols; cx += 1) {
        for (let ry = 0; ry < rows; ry += 1) {
          const val = luma[cx * rows + ry];
          if (val <= 0.04) continue;
          const alpha = Math.min(0.95, 0.25 + val * 0.8);
          ctx.fillStyle = `rgba(218, 255, 224, ${alpha.toFixed(2)})`;
          ctx.fillRect(cx * cellW, h - (ry + 1) * cellH, Math.ceil(cellW), Math.ceil(cellH));
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '10px monospace';
      ctx.fillText('100', 4, 10);
      ctx.fillText('50', 4, h / 2 - 2);
      ctx.fillText('0', 4, h - 4);
    }

    if (mode === 'parade' && waveform) {
      const { cols, rows, r, g, b } = waveform;
      const segW = w / 3;
      const cellW = segW / cols;
      const cellH = h / rows;
      const channels = [
        { data: r, color: '248,113,113', offset: 0 },
        { data: g, color: '74,222,128', offset: segW },
        { data: b, color: '96,165,250', offset: segW * 2 },
      ];

      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(segW, 0);
      ctx.lineTo(segW, h);
      ctx.moveTo(segW * 2, 0);
      ctx.lineTo(segW * 2, h);
      ctx.stroke();

      for (const ch of channels) {
        for (let cx = 0; cx < cols; cx += 1) {
          for (let ry = 0; ry < rows; ry += 1) {
            const val = ch.data[cx * rows + ry];
            if (val <= 0.05) continue;
            const alpha = Math.min(0.95, 0.28 + val * 0.78);
            ctx.fillStyle = `rgba(${ch.color}, ${alpha.toFixed(2)})`;
            ctx.fillRect(
              ch.offset + cx * cellW,
              h - (ry + 1) * cellH,
              Math.ceil(cellW),
              Math.ceil(cellH)
            );
          }
        }
      }
    }

    if (mode === 'vectorscope' && vectorscope) {
      const cx = w / 2;
      const cy = h / 2;
      const radius = Math.min(w, h) * 0.43;

      // Graticule circles
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      [0.35, 0.7, 1].forEach((scale) => {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * scale, 0, Math.PI * 2);
        ctx.stroke();
      });

      // Crosshairs
      ctx.beginPath();
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.stroke();

      // Authentic Skin-Tone line (I-line ~123 degrees from +Cb axis)
      const skinAngle = (-123 * Math.PI) / 180;
      ctx.strokeStyle = 'rgba(255, 160, 122, 0.55)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(skinAngle) * radius, cy + Math.sin(skinAngle) * radius);
      ctx.stroke();

      // Chroma targets labels (R, Mg, B, Cy, G, Yl)
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '10px monospace';
      ctx.fillText('R', cx - 6, cy - radius - 2);
      ctx.fillText('B', cx + radius - 6, cy + 12);
      ctx.fillText('肤色线', 6, 12);

      // Plot real Cb/Cr trace
      const { size, grid } = vectorscope;
      for (let gy = 0; gy < size; gy += 1) {
        for (let gx = 0; gx < size; gx += 1) {
          const val = grid[gy * size + gx];
          if (val <= 0.05) continue;
          const px = cx + (gx / (size - 1) - 0.5) * radius * 2.05;
          const py = cy + (gy / (size - 1) - 0.5) * radius * 2.05;
          ctx.fillStyle = `rgba(110, 231, 183, ${Math.min(0.95, 0.25 + val * 0.8).toFixed(2)})`;
          ctx.fillRect(px, py, 3, 3);
        }
      }
    }
  }, [mode, waveform, vectorscope]);

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-[#0C0D0F] p-0.5">
          {SCOPE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeMode(t.id)}
              className={`min-h-[30px] whitespace-nowrap rounded-md px-2.5 text-[11px] font-medium transition ${
                mode === t.id ? 'bg-[#1C1F25] text-[#FF5B22]' : 'text-[#9DA3AE] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {mode === 'vectorscope' && vectorscope && (
          <span className="font-mono-num text-[11px] text-[#9DA3AE]">
            平均饱和度 {vectorscope.avgSaturation}%
          </span>
        )}
      </div>

      {mode === 'histogram' ? (
        <HistogramChart data={histogram} />
      ) : (
        <canvas
          ref={canvasRef}
          width={360}
          height={128}
          data-testid={`scope-${mode}`}
          aria-label={`专业示波器：${SCOPE_TABS.find((t) => t.id === mode)?.label ?? ''}`}
          className="block h-[128px] w-full rounded-lg border border-white/[0.06] bg-[#090A0C]"
        />
      )}
    </div>
  );
}
