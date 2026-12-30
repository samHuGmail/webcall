import React, { useState } from 'react';
import {
  Check,
  Download,
  FileCode2,
  PlusSquare,
  Share,
  Smartphone,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface InstallCenterProps {
  hasTurn: boolean;
}

const MOBILE_FILES = [
  {
    filename: 'capacitor.config.ts',
    title: 'Capacitor 跨平台配置',
    desc: '连接你的 HTTPS 信令域名，统一管理 iOS 与 Android 应用壳。',
  },
  {
    filename: 'AndroidManifest.xml',
    title: 'Android 权限清单',
    desc: '已内置摄像头、麦克风、蓝牙耳机、5G 网络与防休眠权限。',
  },
  {
    filename: 'Info.plist',
    title: 'iOS 权限声明',
    desc: '已配置中文相机/麦克风授权说明与 VoIP 后台音频模式。',
  },
  {
    filename: 'build-mobile.yml',
    title: 'GitHub Actions 云打包脚本',
    desc: '推送到 GitHub 后自动构建 Android .apk 与 iOS .xcarchive。',
  },
];

export const InstallCenter: React.FC<InstallCenterProps> = ({ hasTurn }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [downloadedFile, setDownloadedFile] = useState<string | null>(null);

  const handleInstallAndroid = async () => {
    if (isInstallable) {
      await install();
    }
  };

  const handleDownload = (filename: string) => {
    const link = document.createElement('a');
    link.href = `/api/mobile-config/${encodeURIComponent(filename)}`;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setDownloadedFile(filename);
    window.setTimeout(() => setDownloadedFile(null), 2000);
  };

  return (
    <section className="mx-auto w-full max-w-5xl">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          iOS 与 Android 客户端安装与打包
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
          在线网页环境无法直接编译生成签名后的原生 <span className="font-mono">.ipa</span> / <span className="font-mono">.apk</span> 安装包。你可以先在两台手机上安装下方 <strong>PWA 独立应用</strong> 立即体验 5G 通话，也可以下载下方原生工程配置文件打包正式安装包。
        </p>
      </div>

      {/* Immediate PWA Install Cards */}
      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Android */}
        <article className="flex flex-col justify-between rounded-2xl bg-white p-6 ring-1 ring-slate-200">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Smartphone className="h-5 w-5" />
              </div>
              {isAndroid && (
                <span className="text-xs font-medium text-emerald-700">当前设备为 Android</span>
              )}
            </div>
            <h2 className="mt-4 text-lg font-semibold text-slate-900">Android 安装方式</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              在 Android Chrome / Edge 打开本页面后，点击下方按钮即可直接安装到桌面应用抽屉，全屏运行无浏览器地址栏。
            </p>
          </div>
          <div className="mt-6">
            {isInstalled ? (
              <div className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-100 text-sm font-medium text-slate-700">
                <Check className="h-4 w-4 text-emerald-600" />
                <span>当前已在独立应用模式中运行</span>
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={handleInstallAndroid}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.98]"
              >
                <Download className="h-4 w-4" />
                <span>立即安装 Android 应用</span>
              </button>
            ) : (
              <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
                在 Android 手机 Chrome 中打开当前网址，点击右上角菜单「<strong>安装应用</strong>」或「<strong>添加到主屏幕</strong>」即可完成安装。
              </p>
            )}
          </div>
        </article>

        {/* iOS */}
        <article className="flex flex-col justify-between rounded-2xl bg-white p-6 ring-1 ring-slate-200">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-900">
                <Smartphone className="h-5 w-5" />
              </div>
              {isIOS && (
                <span className="text-xs font-medium text-slate-900">当前设备为 iOS</span>
              )}
            </div>
            <h2 className="mt-4 text-lg font-semibold text-slate-900">iOS 安装方式</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              在 iPhone / iPad 的 Safari 浏览器打开本页面（请勿在微信内打开，以确保正常调用相机和麦克风），按三步添加到主屏幕：
            </p>
            <ol className="mt-4 space-y-2.5 text-sm text-slate-700">
              <li className="flex items-center gap-2.5">
                <Share className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>点击 Safari 底部「分享」图标</span>
              </li>
              <li className="flex items-center gap-2.5">
                <PlusSquare className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>下滑选择「添加到主屏幕」</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Check className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>点击「添加」，桌面即生成畅连图标</span>
              </li>
            </ol>
          </div>
        </article>
      </div>

      {/* Native APK / IPA packaging kit */}
      <div className="mt-8 rounded-2xl bg-white p-6 ring-1 ring-slate-200 sm:p-8">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              原生安装包打包文件（Capacitor 方案）
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              基于本项目一键封装为 Android APK 与 iOS Xcode 工程，已预设 5G 通话所需权限。
            </p>
          </div>
        </div>

        <ul className="mt-4 divide-y divide-slate-100">
          {MOBILE_FILES.map((item) => {
            const isDone = downloadedFile === item.filename;
            return (
              <li
                key={item.filename}
                className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    <FileCode2 className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                      <span className="font-mono text-xs text-slate-500">{item.filename}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{item.desc}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDownload(item.filename)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {isDone ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>已下载</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>下载文件</span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-5 rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-slate-200">
          <div className="font-medium text-white">本地打包步骤（或直接放入 GitHub Actions 运行 build-mobile.yml）</div>
          <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-5 text-slate-300">
{`npm install && npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
CAPACITOR_SERVER_URL=https://你的线上域名 npx cap add android && npx cap sync android
CAPACITOR_SERVER_URL=https://你的线上域名 npx cap add ios && npx cap sync ios
# Android: npx cap open android  -> Build APK
# iOS (需 Mac + Xcode): npx cap open ios -> Archive / 安装到 iPhone`}
          </pre>
        </div>

        {/* 5G TURN guidance */}
        <div className="mt-6 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-semibold text-slate-900">
            5G 移动网络稳定互通提示（TURN 中继状态：{hasTurn ? '已启用' : '未配置'}）
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            在同 Wi-Fi 或普通网络下，内置公共 STUN 即可完成 P2P 直连。但在双端都使用 5G 蜂窝网络或公司严格防火墙（对称 NAT）时，强烈建议自行部署 <span className="font-mono">coturn</span> 或使用托管 TURN 服务，并在服务端环境变量中填写 <span className="font-mono">TURN_URLS</span>、<span className="font-mono">TURN_USERNAME</span> 与 <span className="font-mono">TURN_CREDENTIAL</span>（密钥仅保留在后端，不会下发到前端源码）。
          </p>
        </div>
      </div>
    </section>
  );
};
