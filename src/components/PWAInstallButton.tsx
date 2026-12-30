import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onOpenGuide?: () => void;
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  onOpenGuide,
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }
    onOpenGuide?.();
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 font-medium text-white transition-colors hover:bg-slate-800 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
          compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[40px] px-4 text-sm'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>{isInstallable ? '安装应用' : isIOS ? '安装到 iOS' : '获取客户端'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <h3 id="ios-install-title" className="text-lg font-semibold text-slate-900">
                在 iPhone / iPad 安装畅连
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="关闭弹窗"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              iOS Safari 暂不支持弹窗直装，按以下步骤即可生成独立全屏应用图标：
            </p>
            <ol className="mt-4 space-y-3 text-sm text-slate-800">
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-900">
                  1
                </span>
                <span className="flex flex-wrap items-center gap-1 leading-6">
                  点击 Safari 底部工具栏的 <Share className="inline h-4 w-4 text-emerald-700" /> <strong>分享</strong> 按钮
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-900">
                  2
                </span>
                <span className="flex flex-wrap items-center gap-1 leading-6">
                  向下滑动并轻点 <PlusSquare className="inline h-4 w-4 text-emerald-700" /> <strong>添加到主屏幕</strong>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-900">
                  3
                </span>
                <span className="leading-6">
                  点击右上角 <strong>添加</strong>，即可像原生 App 一样启动音视频通话
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-6 flex h-11 w-full items-center justify-center rounded-xl bg-slate-900 text-sm font-medium text-white hover:bg-slate-800"
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </>
  );
};
