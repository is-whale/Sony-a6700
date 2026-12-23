import { CheckCircle2, Trash2, X, ArrowDownToLine, FileCode2, Archive } from 'lucide-react';
import type { TransferTask } from '../types/camera';

interface TransferDrawerProps {
  open: boolean;
  tasks: TransferTask[];
  onClose: () => void;
  onClearDone: () => void;
}

export function TransferDrawer({ open, tasks, onClose, onClearDone }: TransferDrawerProps) {
  if (!open) return null;

  const iconForKind = (kind: TransferTask['kind']) => {
    switch (kind) {
      case 'lut-export':
        return <FileCode2 className="h-4 w-4 text-[#FF5B22]" />;
      case 'backup':
        return <Archive className="h-4 w-4 text-[#9DA3AE]" />;
      default:
        return <ArrowDownToLine className="h-4 w-4 text-[#F1F2F4]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="传输队列与导出记录"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-white/[0.08] bg-[#15171B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F2F4]">传输队列与记录</h2>
            <p className="mt-0.5 text-xs text-[#9DA3AE]">共 {tasks.length} 条记录</p>
          </div>
          <div className="flex items-center gap-2">
            {tasks.length > 0 && (
              <button
                type="button"
                onClick={onClearDone}
                className="flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs text-[#9DA3AE] transition hover:bg-white/[0.06] hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空已完成
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭传输队列"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9DA3AE] transition hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tasks.length === 0 ? (
            <div className="flex h-52 flex-col items-center justify-center text-center text-sm text-[#9DA3AE]">
              <p>暂无传输任务</p>
              <p className="mt-1 text-xs text-[#6B7280]">导入照片、导出 .cube LUT 或备份配置时将在此显示进度</p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {tasks.map((task) => (
                <li key={task.id} className="py-3.5">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1C1F25]">
                      {iconForKind(task.kind)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium text-[#F1F2F4]">{task.label}</p>
                        {task.status === 'done' ? (
                          <span className="flex shrink-0 items-center gap-1 text-xs text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            完成
                          </span>
                        ) : (
                          <span className="font-mono-num shrink-0 text-xs text-[#FF5B22]">
                            {task.progress}%
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#9DA3AE]">
                        {task.detail} · {task.createdAt}
                      </p>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${
                            task.status === 'done' ? 'bg-emerald-500' : 'bg-[#FF5B22]'
                          }`}
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
