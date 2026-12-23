import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Play,
  RotateCcw,
  Square,
  Smartphone,
  Timer,
  Aperture,
  Sun,
  Server,
  Trash2,
} from 'lucide-react';
import {
  buildSonyFtpSummary,
  calculateDof,
  calculateNdShutterSec,
  calculateTimelapse,
  formatDurationZh,
  formatShutter,
  parseShutterToSec,
} from '../lib/optics';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { FtpConfig } from '../types/camera';

interface ToolsViewProps {
  freeStorageGb: number;
  ftpConfig: FtpConfig;
  onUpdateFtp: (patch: Partial<FtpConfig>) => void;
  onExportBackup: () => void;
  onResetAppData: () => void;
  onNotify: (msg: string) => void;
}

export function ToolsView({
  freeStorageGb,
  ftpConfig,
  onUpdateFtp,
  onExportBackup,
  onResetAppData,
  onNotify,
}: ToolsViewProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  // Intervalometer / Timelapse state
  const [intervalSec, setIntervalSec] = useState(3);
  const [clipDurationSec, setClipDurationSec] = useState(12);
  const [fps, setFps] = useState(30);
  const [mbPerShot, setMbPerShot] = useState(28);
  const [running, setRunning] = useState(false);
  const [shotsFired, setShotsFired] = useState(0);
  const [countdown, setCountdown] = useState(3);

  // DOF calculator state (APS-C 1.5x α6700)
  const [focalMm, setFocalMm] = useState(35);
  const [aperture, setAperture] = useState(2.8);
  const [focusDistM, setFocusDistM] = useState(3.0);

  // ND calculator state
  const [baseShutter, setBaseShutter] = useState('1/250');
  const [ndStops, setNdStops] = useState(6);

  const [showIosGuide, setShowIosGuide] = useState(false);

  const tlResult = useMemo(
    () =>
      calculateTimelapse({
        intervalSec,
        clipDurationSec,
        fps,
        mbPerShot,
        freeStorageGb,
      }),
    [intervalSec, clipDurationSec, fps, mbPerShot, freeStorageGb]
  );

  const dofResult = useMemo(
    () =>
      calculateDof({
        focalLengthMm: focalMm,
        aperture,
        focusDistanceM: focusDistM,
      }),
    [focalMm, aperture, focusDistM]
  );

  const ndShutterResult = useMemo(
    () => formatShutter(calculateNdShutterSec(parseShutterToSec(baseShutter), ndStops)),
    [baseShutter, ndStops]
  );

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          setShotsFired((s) => {
            const next = s + 1;
            if (next >= tlResult.totalShots) {
              setRunning(false);
              onNotify(`间隔拍摄计划已完成，共触发 ${next} 次快门。`);
            }
            return next;
          });
          return Math.max(1, Math.round(intervalSec));
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, intervalSec, tlResult.totalShots, onNotify]);

  const handleToggleTimer = () => {
    if (running) {
      setRunning(false);
      return;
    }
    setCountdown(Math.max(1, Math.round(intervalSec)));
    setRunning(true);
    onNotify(`已启动间隔拍摄计时：每 ${intervalSec} 秒触发一次快门`);
  };

  const handleCopyFtp = async () => {
    try {
      await navigator.clipboard.writeText(buildSonyFtpSummary(ftpConfig));
    } catch {
      // ignore
    }
    onNotify('已复制索尼 FTP 传图配置指引（适用于 α7 IV / α7C II 等内置 FTP 机型；α6700 需走 PTP/IP）');
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-5">
        <h1 className="font-display text-lg font-semibold text-[#F1F2F4]">专业拓展工具箱</h1>
        <p className="mt-0.5 text-xs text-[#9DA3AE]">
          针对索尼 α6700 外拍打造的增强工具：间隔拍摄、APS-C 景深超焦距、ND 曝光换算、FTP 自动传图与安卓 PWA 安装
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Intervalometer & Timelapse Calculator */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
          <div className="flex items-center gap-2.5">
            <Timer className="h-4 w-4 text-[#FF5B22]" />
            <h2 className="font-display text-base font-semibold text-[#F1F2F4]">间隔拍摄与延时计算器</h2>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="block text-xs text-[#9DA3AE]">
              拍摄间隔 (秒)
              <input
                type="number"
                min={1}
                max={3600}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Math.max(1, Number(e.target.value) || 1))}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
              />
            </label>
            <label className="block text-xs text-[#9DA3AE]">
              成片时长 (秒)
              <input
                type="number"
                min={1}
                max={300}
                value={clipDurationSec}
                onChange={(e) => setClipDurationSec(Math.max(1, Number(e.target.value) || 1))}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
              />
            </label>
            <label className="block text-xs text-[#9DA3AE]">
              成片帧率 (FPS)
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
              >
                <option value={24}>24 fps</option>
                <option value={25}>25 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </label>
            <label className="block text-xs text-[#9DA3AE]">
              单张体积 (MB)
              <input
                type="number"
                min={4}
                max={120}
                value={mbPerShot}
                onChange={(e) => setMbPerShot(Math.max(1, Number(e.target.value) || 28))}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
              />
            </label>
          </div>

          <dl className="mt-4 grid grid-cols-3 gap-2 border-y border-white/[0.07] py-3.5 text-center">
            <div>
              <dt className="text-[11px] text-[#9DA3AE]">总拍摄张数</dt>
              <dd className="font-mono-num mt-0.5 text-base font-semibold text-[#F1F2F4]">
                {tlResult.totalShots} 张
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#9DA3AE]">预计耗时</dt>
              <dd className="font-mono-num mt-0.5 text-base font-semibold text-[#F1F2F4]">
                {formatDurationZh(tlResult.shootingDurationSec)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[#9DA3AE]">预计占用</dt>
              <dd
                className={`font-mono-num mt-0.5 text-base font-semibold ${
                  tlResult.exceedsCard ? 'text-red-400' : 'text-[#F1F2F4]'
                }`}
              >
                {tlResult.estimatedStorageGb.toFixed(1)} GB
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="font-mono-num text-xs text-[#C7CCD6]">
              已触发：{shotsFired} / {tlResult.totalShots}
              {running ? ` · 下次 ${countdown}s` : ''}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleToggleTimer}
                className={`flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition ${
                  running ? 'bg-red-600 hover:bg-red-500' : 'bg-[#FF5B22] hover:bg-[#FF6E3B]'
                }`}
              >
                {running ? <Square className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                {running ? '停止计时' : '开始间隔拍摄'}
              </button>
              <button
                type="button"
                aria-label="重置计时器"
                onClick={() => {
                  setRunning(false);
                  setShotsFired(0);
                  setCountdown(intervalSec);
                }}
                className="flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-[#1C1F25] text-[#C7CCD6] hover:bg-white/[0.1]"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        {/* APS-C DOF & Hyperfocal + ND Calculator */}
        <section className="flex flex-col gap-5 rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
          <div>
            <div className="flex items-center gap-2.5">
              <Aperture className="h-4 w-4 text-[#FF5B22]" />
              <h2 className="font-display text-base font-semibold text-[#F1F2F4]">景深与超焦距计算 (APS-C 1.5×)</h2>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <label className="block text-xs text-[#9DA3AE]">
                焦距 (mm)
                <input
                  type="number"
                  min={8}
                  max={600}
                  value={focalMm}
                  onChange={(e) => setFocalMm(Math.max(8, Number(e.target.value) || 35))}
                  className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                />
              </label>
              <label className="block text-xs text-[#9DA3AE]">
                光圈 (F)
                <input
                  type="number"
                  min={1.0}
                  max={32}
                  step={0.1}
                  value={aperture}
                  onChange={(e) => setAperture(Math.max(1.0, Number(e.target.value) || 2.8))}
                  className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                />
              </label>
              <label className="block text-xs text-[#9DA3AE]">
                对焦距离 (m)
                <input
                  type="number"
                  min={0.2}
                  max={500}
                  step={0.5}
                  value={focusDistM}
                  onChange={(e) => setFocusDistM(Math.max(0.2, Number(e.target.value) || 3))}
                  className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4] focus:border-[#FF5B22] focus:outline-none"
                />
              </label>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-xl bg-[#1C1F25] p-2.5 text-center">
                <dt className="text-[#9DA3AE]">等效全画幅</dt>
                <dd className="font-mono-num mt-0.5 text-sm font-semibold text-white">
                  {dofResult.equivalentFocalMm}mm
                </dd>
              </div>
              <div className="rounded-xl bg-[#1C1F25] p-2.5 text-center">
                <dt className="text-[#9DA3AE]">超焦距</dt>
                <dd className="font-mono-num mt-0.5 text-sm font-semibold text-[#FF5B22]">
                  {dofResult.hyperfocalM.toFixed(1)}m
                </dd>
              </div>
              <div className="rounded-xl bg-[#1C1F25] p-2.5 text-center">
                <dt className="text-[#9DA3AE]">近/远清晰</dt>
                <dd className="font-mono-num mt-0.5 text-sm font-semibold text-white">
                  {dofResult.nearLimitM.toFixed(1)}–{dofResult.farLimitM === null ? '∞' : `${dofResult.farLimitM.toFixed(1)}m`}
                </dd>
              </div>
              <div className="rounded-xl bg-[#1C1F25] p-2.5 text-center">
                <dt className="text-[#9DA3AE]">总景深</dt>
                <dd className="font-mono-num mt-0.5 text-sm font-semibold text-white">
                  {dofResult.totalDofM === null ? '∞' : `${dofResult.totalDofM.toFixed(2)}m`}
                </dd>
              </div>
            </dl>
          </div>

          <div className="border-t border-white/[0.07] pt-4">
            <div className="flex items-center gap-2.5">
              <Sun className="h-4 w-4 text-[#FF5B22]" />
              <h3 className="text-sm font-semibold text-[#F1F2F4]">ND 减光镜长曝光换算</h3>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="flex-1 min-w-[110px] text-xs text-[#9DA3AE]">
                裸镜快门
                <select
                  value={baseShutter}
                  onChange={(e) => setBaseShutter(e.target.value)}
                  className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4]"
                >
                  {['1/4000', '1/1000', '1/500', '1/250', '1/125', '1/60', '1/30', '1/15', '1/4'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>

              <label className="flex-1 min-w-[120px] text-xs text-[#9DA3AE]">
                ND 减光档数
                <select
                  value={ndStops}
                  onChange={(e) => setNdStops(Number(e.target.value))}
                  className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-sm text-[#F1F2F4]"
                >
                  <option value={3}>ND8 (3 档)</option>
                  <option value={6}>ND64 (6 档)</option>
                  <option value={10}>ND1000 (10 档)</option>
                </select>
              </label>

              <div className="min-w-[110px] rounded-xl bg-[#FF5B22]/15 px-4 py-2 text-center ring-1 ring-[#FF5B22]/40">
                <p className="text-[11px] text-[#FF9B73]">推荐快门</p>
                <p className="font-mono-num text-lg font-semibold text-white">{ndShutterResult}</p>
              </div>
            </div>
          </div>
        </section>

        {/* FTP Auto Transfer Config */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Server className="h-4 w-4 text-[#FF5B22]" />
              <h2 className="font-display text-base font-semibold text-[#F1F2F4]">FTP 自动传图配置助手</h2>
            </div>
            <button
              type="button"
              onClick={handleCopyFtp}
              className="flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1C1F25] px-3 text-xs text-[#C7CCD6] hover:bg-white/[0.1]"
            >
              <Copy className="h-3.5 w-3.5" />
              复制配置
            </button>
          </div>
          <p className="mt-1 text-xs text-[#9DA3AE]">
            适用于 α7 IV / α7C II 等带内置 FTP 的机身；α6700 固件无内置 FTP 客户端，需走 Wi-Fi PTP/IP 或 USB-C
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="block text-xs text-[#9DA3AE]">
              手机热点主机 IP
              <input
                type="text"
                value={ftpConfig.host}
                onChange={(e) => onUpdateFtp({ host: e.target.value })}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
              />
            </label>
            <label className="block text-xs text-[#9DA3AE]">
              端口
              <input
                type="number"
                value={ftpConfig.port}
                onChange={(e) => onUpdateFtp({ port: Number(e.target.value) || 2121 })}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
              />
            </label>
            <label className="block text-xs text-[#9DA3AE]">
              目标目录
              <input
                type="text"
                value={ftpConfig.targetDir}
                onChange={(e) => onUpdateFtp({ targetDir: e.target.value })}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
              />
            </label>
            <label className="block text-xs text-[#9DA3AE]">
              登录用户名
              <input
                type="text"
                value={ftpConfig.username}
                onChange={(e) => onUpdateFtp({ username: e.target.value })}
                className="font-mono-num mt-1 min-h-[42px] w-full rounded-xl border border-white/[0.1] bg-[#0C0D0F] px-3 text-xs text-[#F1F2F4]"
              />
            </label>
          </div>
        </section>

        {/* Android PWA Installation & Data Management */}
        <section className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
          <div>
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-4 w-4 text-[#FF5B22]" />
              <h2 className="font-display text-base font-semibold text-[#F1F2F4]">安卓安装与本地数据管理</h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#9DA3AE]">
              本应用支持离线缓存安装至安卓桌面（PWA），在连接 α6700 无外网 Wi-Fi 热点时仍可流畅管理 LUT、查看直方图、使用光学计算器及导入本地照片。
            </p>

            <div className="mt-4 flex flex-wrap gap-2.5">
              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#FF5B22] px-4 text-sm font-semibold text-white hover:bg-[#FF6E3B]"
                >
                  <Download className="h-4 w-4" />
                  安装到安卓桌面
                </button>
              )}
              {!isInstalled && !isInstallable && isIOS && (
                <button
                  type="button"
                  onClick={() => setShowIosGuide(true)}
                  className="min-h-[44px] rounded-xl bg-[#1C1F25] px-4 text-xs font-medium text-[#F1F2F4] hover:bg-white/[0.1]"
                >
                  iPhone 添加到主屏幕指引
                </button>
              )}
              {isInstalled && (
                <span className="flex min-h-[40px] items-center text-xs text-emerald-400">
                  已作为独立应用安装在当前设备
                </span>
              )}
              <button
                type="button"
                onClick={onExportBackup}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1C1F25] px-4 text-xs font-medium text-[#F1F2F4] hover:bg-white/[0.1]"
              >
                <Download className="h-3.5 w-3.5" />
                导出全部设置备份
              </button>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4">
            <span className="text-xs text-[#9DA3AE]">清空自定义 LUT、评分与本地缓存</span>
            <button
              type="button"
              onClick={onResetAppData}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1C1F25] px-3 text-xs text-red-400 hover:bg-red-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              恢复出厂状态
            </button>
          </div>
        </section>
      </div>

      {/* Honest Capability Boundary Matrix: Creators' App & Monitor+ vs PWA vs Native Android */}
      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#15171B] p-5 sm:p-6">
        <h2 className="font-display text-base font-semibold text-[#F1F2F4]">
          Creators’ App / Monitor+ 能力覆盖与原生边界说明
        </h2>
        <p className="mt-1 text-xs text-[#9DA3AE]">
          注：索尼官方 Camera Remote SDK 仅支持 Win/Mac/Linux（无原生 Android 版），且 α6700 固件无内置 FTP 客户端。本自研 APK 已通过公开开源协议栈实现 BLE 快门/GPS、SAF SD 卡直写、USB 检测与 UVC 监看，并预留 libgphoto2 (≥2.5.32) NDK 与 Wi-Fi PTP/IP 接入位。
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[#9DA3AE]">
                <th className="py-2.5 pr-4 font-medium">核心功能模块</th>
                <th className="py-2.5 pr-4 font-medium">当前源码（编译 APK 后）</th>
                <th className="py-2.5 font-medium">下一步完全体扩展</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-[#E5E7EB]">
              <tr>
                <td className="py-2.5 pr-4">BLE 远程快门 / 录像 / GPS 地理标记</td>
                <td className="py-2.5 pr-4 text-emerald-400">已内置原生 Kotlin 插件（FF01 / DD11）</td>
                <td className="py-2.5 text-[#9DA3AE]">可追加后台开机自动唤醒服务</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">3D LUT (.cube)、8 套水印模板与直存相册</td>
                <td className="py-2.5 pr-4 text-emerald-400">已完全实现（MediaStore + SAF 写 SD 卡）</td>
                <td className="py-2.5 text-[#9DA3AE]">已可离线独立取代多款水印 App</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">波形图 / RGB 分量 / 矢量示波器 / 假色 / 采集卡</td>
                <td className="py-2.5 pr-4 text-emerald-400">已完全实现（UVC getUserMedia）</td>
                <td className="py-2.5 text-[#9DA3AE]">可接原生 UVC 库进一步降延迟</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">USB-C 有线双向调参、取景与 RAW 拉取</td>
                <td className="py-2.5 pr-4 text-amber-300">已实现机身检测与授权（0x054C）</td>
                <td className="py-2.5 text-[#F1F2F4]">Ubuntu NDK 编译 libgphoto2 ≥2.5.32</td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4">Wi-Fi 无线传图（免云端 / 无内置 FTP）</td>
                <td className="py-2.5 pr-4 text-amber-300">当前仅支持本地相册导入与配置</td>
                <td className="py-2.5 text-[#F1F2F4]">参考 SonyPhotoTransfer 接入 PTP/IP</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#0C0D0F] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F1F2F4]">已内置 Capacitor 安卓打包工程与 Kotlin 插件源码（支持 Ubuntu 22.04 编译）</p>
            <p className="mt-0.5 font-mono-num text-[11px] text-[#9DA3AE]">
              ANDROID_APK_GUIDE.md · capacitor.config.ts · android-native/AlphaLinkSonyBridgePlugin.kt · .github/workflows/build-android-apk.yml
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const cmd = 'npm install && npm run build && npx cap add android && npx cap sync android';
              try {
                await navigator.clipboard.writeText(cmd);
              } catch {
                // ignore
              }
              onNotify('已复制 Capacitor APK 初始化命令（详见项目根目录 ANDROID_APK_GUIDE.md）');
            }}
            className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-[#FF5B22] px-4 text-xs font-semibold text-white hover:bg-[#FF6E3B]"
          >
            复制打包命令
          </button>
        </div>
      </section>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#15171B] p-6">
            <h3 className="font-display text-base font-semibold text-white">添加到主屏幕</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#C7CCD6]">
              1. 点击浏览器底部的「分享」按钮。<br />
              2. 下滑选择「添加到主屏幕」，即可离线作为独立应用使用。
            </p>
            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-xl bg-[#FF5B22] text-sm font-semibold text-white"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
