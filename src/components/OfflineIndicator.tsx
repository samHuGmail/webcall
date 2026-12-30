import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 right-4 z-50 mx-auto flex max-w-sm items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-medium text-white shadow-lg sm:bottom-5 sm:left-5 sm:right-auto sm:mx-0"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>当前设备已离线，请检查 5G 或 Wi-Fi 网络连接</span>
    </div>
  );
};
