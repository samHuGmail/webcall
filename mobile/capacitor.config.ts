import type { CapacitorConfig } from '@capacitor/cli';

// 替换为你的线上 HTTPS 后端部署地址（WebRTC 在 iOS/Android 上必须使用 HTTPS）
const SERVER_URL = process.env.CAPACITOR_SERVER_URL || 'https://your-deployed-linkcall-domain.com';

const config: CapacitorConfig = {
  appId: 'com.linkcall.webrtc',
  appName: '畅连 LinkCall',
  webDir: 'dist',
  server: {
    url: SERVER_URL,
    cleartext: false,
    allowNavigation: ['*'],
  },
  ios: {
    contentInset: 'always',
    allowsLinkPreview: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#0B1220',
      showSpinner: false,
    },
  },
};

export default config;
