import { applyLutToImageData } from './cubeLut';
import type { CubeLutData } from '../types/camera';

export type WatermarkTemplateId =
  | 'single-line'
  | 'dual-optical'
  | 'frosted-glass'
  | 'gallery-dark'
  | 'dazz-polaroid'
  | 'dazz-filmstrip'
  | 'corner-minimal'
  | 'alpha-badge';

export type AccentColorId = 'alpha-orange' | 'leica-red' | 'obsidian' | 'warm-gold' | 'pure-white';

export interface WatermarkConfig {
  template: WatermarkTemplateId;
  cameraText: string;
  lensText: string;
  focalText: string;
  apertureText: string;
  shutterText: string;
  isoText: string;
  dateText: string;
  locationText: string;
  authorText: string;
  filmStockText: string;
  showBrandMark: boolean;
  showDateStamp: boolean; // Classic Dazz quartz LED orange date stamp
  showLightLeak: boolean; // Subtle Dazz warm edge flare
  showShadow: boolean;
  accent: AccentColorId;
  paddingScale: number; // 0.5 to 1.6
  cornerRadius: number; // 0 to 28
  maxOutputEdge: 1400 | 2400 | 4096;
}

export interface WatermarkTemplateMeta {
  id: WatermarkTemplateId;
  name: string;
  styleGroup: '一行水印' | '光影水印' | 'Dazz 胶片' | '典藏画框';
  desc: string;
}

export const WATERMARK_TEMPLATES: WatermarkTemplateMeta[] = [
  {
    id: 'single-line',
    name: '极简白边一行',
    styleGroup: '一行水印',
    desc: '经典白底画框，左型号右参数，一行呈现干净克制',
  },
  {
    id: 'dual-optical',
    name: '光影双栏铭牌',
    styleGroup: '光影水印',
    desc: '机身镜头与曝光参数分栏排版，附带竖线分割与地点时间',
  },
  {
    id: 'frosted-glass',
    name: '毛玻璃光影悬浮',
    styleGroup: '光影水印',
    desc: '以原图自身虚化作氛围背景，内嵌阴影画框与悬浮铭牌',
  },
  {
    id: 'alpha-badge',
    name: 'Alpha 橙标铭牌',
    styleGroup: '光影水印',
    desc: '带 α6700 橙色标识与焦段/色彩配方信息，辨识度拉满',
  },
  {
    id: 'dazz-polaroid',
    name: 'Dazz 拍立得相纸',
    styleGroup: 'Dazz 胶片',
    desc: '暖白相纸宽下巴比例，支持胶片日期戳与手写感注脚',
  },
  {
    id: 'dazz-filmstrip',
    name: '35mm 胶片齿孔',
    styleGroup: 'Dazz 胶片',
    desc: '黑色片基与真实打孔齿边，附带橙色片边编号印记',
  },
  {
    id: 'gallery-dark',
    name: '暗房典藏黑框',
    styleGroup: '典藏画框',
    desc: '哑光深炭画廊衬框，适配雨夜扫街、黑白与电影感作品',
  },
  {
    id: 'corner-minimal',
    name: '无边框角标直出',
    styleGroup: '一行水印',
    desc: '保留完整满屏画面，仅在右下角叠加克制的透明参数水印',
  },
];

export const ACCENT_HEX: Record<AccentColorId, string> = {
  'alpha-orange': '#FF5B22',
  'leica-red': '#E11D48',
  obsidian: '#111827',
  'warm-gold': '#D4A557',
  'pure-white': '#F8FAFC',
};

export function formatQuartzDate(dateStr: string): string {
  const m = dateStr.match(/(\d{4})[-/.](\d{2})[-/.](\d{2})/);
  if (m) return `'${m[1].slice(2)} ${m[2]} ${m[3]}`;
  return "'26 12 23";
}

export function formatExifRow(cfg: WatermarkConfig): string {
  return [cfg.focalText, cfg.apertureText, cfg.shutterText, cfg.isoText]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('  ');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  accentHex: string,
  darkBg: boolean
) {
  ctx.save();
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = Math.max(2, size * 0.12);
  ctx.beginPath();
  ctx.arc(x + size / 2, y, size * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = darkBg ? '#F8FAFC' : '#111827';
  ctx.font = `700 ${Math.round(size * 0.56)}px "Bricolage Grotesque", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('α', x + size / 2, y + size * 0.02);
  ctx.restore();
}

function drawDazzDateStamp(
  ctx: CanvasRenderingContext2D,
  photoX: number,
  photoY: number,
  photoW: number,
  photoH: number,
  dateText: string
) {
  const stamp = formatQuartzDate(dateText);
  const fontSize = Math.max(14, Math.round(photoW * 0.032));
  const x = photoX + photoW - Math.round(photoW * 0.045);
  const y = photoY + photoH - Math.round(photoH * 0.048);

  ctx.save();
  ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(255, 86, 20, 0.9)';
  ctx.shadowBlur = Math.round(fontSize * 0.45);
  ctx.fillStyle = '#FF7A2F';
  ctx.fillText(stamp, x, y);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#FFD0A6';
  ctx.fillText(stamp, x, y);
  ctx.restore();
}

function drawLightLeak(
  ctx: CanvasRenderingContext2D,
  photoX: number,
  photoY: number,
  photoW: number,
  photoH: number
) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const grad = ctx.createRadialGradient(
    photoX + photoW * 0.04,
    photoY + photoH * 0.25,
    0,
    photoX + photoW * 0.04,
    photoY + photoH * 0.25,
    photoW * 0.46
  );
  grad.addColorStop(0, 'rgba(255, 118, 46, 0.42)');
  grad.addColorStop(0.45, 'rgba(255, 178, 86, 0.16)');
  grad.addColorStop(1, 'rgba(255, 118, 46, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(photoX, photoY, photoW, photoH);
  ctx.restore();
}

export interface RenderWatermarkResult {
  width: number;
  height: number;
}

/**
 * Render a full-featured watermarked photo onto the target HTMLCanvasElement.
 * Supports optional 3D LUT baking before stamping frame, date stamp, and EXIF metadata.
 */
export function renderWatermarkedCanvas(
  target: HTMLCanvasElement,
  sourceImg: HTMLImageElement,
  config: WatermarkConfig,
  lut: CubeLutData | null = null,
  lutIntensity = 1
): RenderWatermarkResult {
  const natW = sourceImg.naturalWidth || 1200;
  const natH = sourceImg.naturalHeight || 900;
  const longest = Math.max(natW, natH);
  const scale = Math.min(1, config.maxOutputEdge / longest);
  const pw = Math.max(320, Math.round(natW * scale));
  const ph = Math.max(240, Math.round(natH * scale));

  // Pre-render LUT-graded photo onto offscreen canvas
  const graded = document.createElement('canvas');
  graded.width = pw;
  graded.height = ph;
  const gctx = graded.getContext('2d', { willReadFrequently: Boolean(lut) });
  if (gctx) {
    gctx.drawImage(sourceImg, 0, 0, pw, ph);
    if (lut && lutIntensity > 0) {
      try {
        const frame = gctx.getImageData(0, 0, pw, ph);
        applyLutToImageData(frame.data, pw, lut, lutIntensity, 0);
        gctx.putImageData(frame, 0, 0);
      } catch {
        // Ignore if tainted
      }
    }
  }

  const pScale = Math.max(0.45, Math.min(1.6, config.paddingScale));
  const accentHex = ACCENT_HEX[config.accent];
  const baseUnit = Math.max(12, Math.round(Math.min(pw, ph) * 0.04));
  const exifRow = formatExifRow(config);
  const radius = Math.round((config.cornerRadius / 1000) * Math.min(pw, ph) * 1.4);

  let outW = pw;
  let outH = ph;
  let photoX = 0;
  let photoY = 0;
  let barTop = ph;
  let barH = 0;

  switch (config.template) {
    case 'corner-minimal':
      outW = pw;
      outH = ph;
      photoX = 0;
      photoY = 0;
      break;
    case 'frosted-glass': {
      const pad = Math.round(baseUnit * 2.1 * pScale);
      barH = Math.round(baseUnit * 2.65);
      outW = pw + pad * 2;
      outH = ph + pad * 2 + barH;
      photoX = pad;
      photoY = pad;
      barTop = ph + pad;
      break;
    }
    case 'dazz-polaroid': {
      const side = Math.round(baseUnit * 1.5 * pScale);
      const bottom = Math.round(baseUnit * 4.4 * pScale);
      outW = pw + side * 2;
      outH = ph + side + bottom;
      photoX = side;
      photoY = side;
      barTop = side + ph;
      barH = bottom;
      break;
    }
    case 'dazz-filmstrip': {
      const side = Math.round(baseUnit * 1.0 * pScale);
      const topBottom = Math.round(baseUnit * 2.55 * pScale);
      outW = pw + side * 2;
      outH = ph + topBottom * 2;
      photoX = side;
      photoY = topBottom;
      barTop = topBottom + ph;
      barH = topBottom;
      break;
    }
    default: {
      const pad = Math.round(baseUnit * 0.9 * pScale);
      barH = Math.round(baseUnit * 2.65);
      outW = pw + pad * 2;
      outH = ph + pad + barH;
      photoX = pad;
      photoY = pad;
      barTop = pad + ph;
      break;
    }
  }

  target.width = outW;
  target.height = outH;
  const ctx = target.getContext('2d');
  if (!ctx) return { width: outW, height: outH };

  const isDark =
    config.template === 'gallery-dark' ||
    config.template === 'dazz-filmstrip' ||
    config.template === 'frosted-glass';

  // 1) Draw background frame
  if (config.template === 'frosted-glass') {
    ctx.save();
    ctx.filter = `blur(${Math.round(Math.min(outW, outH) * 0.045)}px) brightness(0.68) saturate(1.15)`;
    // Cover canvas with stretched/cropped image so no edge gaps appear after blur
    const bleed = Math.round(Math.max(outW, outH) * 0.08);
    ctx.drawImage(graded, -bleed, -bleed, outW + bleed * 2, outH + bleed * 2);
    ctx.restore();
    ctx.fillStyle = 'rgba(12, 13, 15, 0.28)';
    ctx.fillRect(0, 0, outW, outH);
    const barScrim = ctx.createLinearGradient(0, barTop - baseUnit * 0.8, 0, outH);
    barScrim.addColorStop(0, 'rgba(9, 10, 12, 0)');
    barScrim.addColorStop(1, 'rgba(9, 10, 12, 0.56)');
    ctx.fillStyle = barScrim;
    ctx.fillRect(0, barTop - baseUnit * 0.8, outW, outH - (barTop - baseUnit * 0.8));
  } else if (config.template === 'gallery-dark') {
    ctx.fillStyle = '#0F1013';
    ctx.fillRect(0, 0, outW, outH);
  } else if (config.template === 'dazz-filmstrip') {
    ctx.fillStyle = '#09090B';
    ctx.fillRect(0, 0, outW, outH);
    // Draw authentic 35mm sprocket perforations
    const holeW = Math.round(barH * 0.34);
    const holeH = Math.round(barH * 0.48);
    const gap = Math.round(holeW * 2.1);
    const topHoleY = Math.round((photoY - holeH) / 2);
    const botHoleY = Math.round(barTop + (barH - holeH) / 2);
    ctx.fillStyle = '#202227';
    for (let x = Math.round(holeW * 0.8); x < outW - holeW; x += gap) {
      drawRoundedRect(ctx, x, topHoleY, holeW, holeH, Math.round(holeW * 0.22));
      ctx.fill();
      drawRoundedRect(ctx, x, botHoleY, holeW, holeH, Math.round(holeW * 0.22));
      ctx.fill();
    }
  } else if (config.template === 'dazz-polaroid') {
    ctx.fillStyle = '#F7F4EC';
    ctx.fillRect(0, 0, outW, outH);
    // Subtle paper grain border
    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, outW - 2, outH - 2);
  } else if (config.template !== 'corner-minimal') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
  }

  // 2) Draw inner photo with optional shadow and rounded corners
  ctx.save();
  if (config.showShadow && config.template !== 'corner-minimal' && config.template !== 'dazz-filmstrip') {
    ctx.shadowColor = isDark ? 'rgba(0,0,0,0.62)' : 'rgba(15,23,42,0.22)';
    ctx.shadowBlur = Math.round(baseUnit * 0.9);
    ctx.shadowOffsetY = Math.round(baseUnit * 0.28);
    drawRoundedRect(ctx, photoX, photoY, pw, ph, radius);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.shadowColor = 'transparent';
  }
  drawRoundedRect(ctx, photoX, photoY, pw, ph, config.template === 'corner-minimal' ? 0 : radius);
  ctx.clip();
  ctx.drawImage(graded, photoX, photoY, pw, ph);
  if (config.showLightLeak) {
    drawLightLeak(ctx, photoX, photoY, pw, ph);
  }
  if (config.showDateStamp) {
    drawDazzDateStamp(ctx, photoX, photoY, pw, ph, config.dateText);
  }
  ctx.restore();

  // 3) Render typography per template
  const fgPrimary = isDark ? '#F3F4F6' : '#111827';
  const fgMuted = isDark ? 'rgba(243,244,246,0.82)' : '#525965';
  const midY = barTop + barH / 2;
  const fTitle = Math.max(14, Math.round(baseUnit * 0.62));
  const fSub = Math.max(11, Math.round(baseUnit * 0.42));

  if (config.template === 'single-line' || config.template === 'gallery-dark') {
    let leftX = photoX + Math.round(baseUnit * 0.1);
    if (config.showBrandMark) {
      drawBrandMark(ctx, leftX, midY, fTitle * 1.45, accentHex, isDark);
      leftX += fTitle * 1.95;
    }
    ctx.fillStyle = fgPrimary;
    ctx.font = `700 ${fTitle}px "Bricolage Grotesque", "Noto Sans SC", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(config.cameraText, leftX, midY);

    ctx.fillStyle = fgMuted;
    ctx.font = `500 ${fSub}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(exifRow, photoX + pw - Math.round(baseUnit * 0.1), midY);
  } else if (config.template === 'dual-optical' || config.template === 'frosted-glass') {
    let leftX = photoX + Math.round(baseUnit * 0.1);
    if (config.showBrandMark) {
      drawBrandMark(ctx, leftX, midY, fTitle * 1.5, accentHex, isDark);
      leftX += fTitle * 2.05;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fgPrimary;
    ctx.font = `700 ${fTitle}px "Bricolage Grotesque", "Noto Sans SC", sans-serif`;
    ctx.fillText(config.cameraText, leftX, midY - fSub * 0.56);

    ctx.fillStyle = fgMuted;
    ctx.font = `500 ${fSub}px "Manrope", "Noto Sans SC", sans-serif`;
    ctx.fillText(
      [config.lensText, config.authorText].filter(Boolean).join(' · '),
      leftX,
      midY + fSub * 0.72
    );

    const rightX = photoX + pw - Math.round(baseUnit * 0.1);
    ctx.textAlign = 'right';
    ctx.fillStyle = fgPrimary;
    ctx.font = `600 ${Math.round(fSub * 1.12)}px "JetBrains Mono", monospace`;
    const exifWidth = ctx.measureText(exifRow).width;
    ctx.fillText(exifRow, rightX, midY - fSub * 0.56);

    ctx.fillStyle = fgMuted;
    ctx.font = `400 ${Math.round(fSub * 0.98)}px "Manrope", "Noto Sans SC", sans-serif`;
    const rightMetaText = [config.dateText, config.locationText].filter(Boolean).join('  ·  ');
    const rightMetaWidth = ctx.measureText(rightMetaText).width;
    ctx.fillText(rightMetaText, rightX, midY + fSub * 0.72);

    // Subtle vertical divider placed cleanly to the left of the wider right-side line
    const rightBlockWidth = Math.max(exifWidth, rightMetaWidth);
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.24)' : 'rgba(17,24,39,0.16)';
    ctx.lineWidth = Math.max(1, Math.round(baseUnit * 0.04));
    ctx.beginPath();
    ctx.moveTo(rightX - rightBlockWidth - baseUnit * 0.65, midY - fSub * 1.05);
    ctx.lineTo(rightX - rightBlockWidth - baseUnit * 0.65, midY + fSub * 1.05);
    ctx.stroke();
  } else if (config.template === 'alpha-badge') {
    const badgeH = Math.round(fTitle * 1.55);
    const leftX = photoX + Math.round(baseUnit * 0.1);
    ctx.fillStyle = accentHex;
    drawRoundedRect(ctx, leftX, midY - badgeH / 2, Math.round(badgeH * 1.4), badgeH, Math.round(badgeH * 0.22));
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(fTitle * 0.88)}px "Bricolage Grotesque", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('α67', leftX + badgeH * 0.7, midY + 1);

    const textX = leftX + badgeH * 1.75;
    ctx.textAlign = 'left';
    ctx.fillStyle = fgPrimary;
    ctx.font = `700 ${fTitle}px "Bricolage Grotesque", "Noto Sans SC", sans-serif`;
    ctx.fillText(config.cameraText, textX, midY - fSub * 0.54);

    ctx.fillStyle = fgMuted;
    ctx.font = `500 ${fSub}px "Manrope", "Noto Sans SC", sans-serif`;
    ctx.fillText(config.lensText, textX, midY + fSub * 0.7);

    const rightX = photoX + pw - Math.round(baseUnit * 0.1);
    ctx.textAlign = 'right';
    ctx.fillStyle = fgPrimary;
    ctx.font = `600 ${Math.round(fSub * 1.08)}px "JetBrains Mono", monospace`;
    ctx.fillText(exifRow, rightX, midY - fSub * 0.54);

    ctx.fillStyle = accentHex;
    ctx.font = `600 ${Math.round(fSub * 0.92)}px "JetBrains Mono", monospace`;
    ctx.fillText(config.filmStockText || config.dateText, rightX, midY + fSub * 0.7);
  } else if (config.template === 'dazz-polaroid') {
    const centerX = outW / 2;
    const polTitle = Math.round(fTitle * 1.24);
    const polSub = Math.round(fSub * 1.16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#18181B';
    ctx.font = `600 ${polTitle}px "Manrope", "Noto Sans SC", sans-serif`;
    ctx.fillText(
      [config.locationText || config.filmStockText, config.dateText.slice(0, 10)]
        .filter(Boolean)
        .join('  —  '),
      centerX,
      midY - polSub * 0.78
    );
    ctx.fillStyle = '#52525B';
    ctx.font = `500 ${polSub}px "JetBrains Mono", monospace`;
    ctx.fillText(`${config.cameraText}  ·  ${exifRow}`, centerX, midY + polSub * 0.96);
  } else if (config.template === 'dazz-filmstrip') {
    // Classic orange edge print code between top and bottom film borders
    ctx.font = `600 ${Math.max(10, Math.round(baseUnit * 0.34))}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#F59E0B';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText(`▸ 36A   ${config.filmStockText || 'KODAK PORTRA 400'}`, photoX, photoY - Math.round(baseUnit * 0.16));
    ctx.textAlign = 'right';
    ctx.fillText(config.cameraText, photoX + pw, photoY - Math.round(baseUnit * 0.16));

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(exifRow, photoX, barTop + Math.round(baseUnit * 0.18));
    ctx.textAlign = 'right';
    ctx.fillText(config.dateText.slice(0, 10), photoX + pw, barTop + Math.round(baseUnit * 0.18));
  } else if (config.template === 'corner-minimal') {
    const padX = Math.round(pw * 0.036);
    const padY = Math.round(ph * 0.042);
    ctx.save();
    const grad = ctx.createLinearGradient(0, ph * 0.72, 0, ph);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, ph * 0.72, pw, ph * 0.28);

    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(fTitle * 0.95)}px "Bricolage Grotesque", "Noto Sans SC", sans-serif`;
    ctx.fillText(config.cameraText, pw - padX, ph - padY - fSub * 1.15);

    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.font = `500 ${Math.round(fSub * 0.95)}px "JetBrains Mono", monospace`;
    ctx.fillText(exifRow, pw - padX, ph - padY);
    ctx.restore();
  }

  return { width: outW, height: outH };
}
