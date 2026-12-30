import { useCallback, useEffect, useState } from 'react';

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
}

export interface AvailableDevices {
  audioInputs: MediaDeviceOption[];
  videoInputs: MediaDeviceOption[];
  audioOutputs: MediaDeviceOption[];
}

export function useMediaDevices() {
  const [devices, setDevices] = useState<AvailableDevices>({
    audioInputs: [],
    videoInputs: [],
    audioOutputs: [],
  });

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const audioInputs: MediaDeviceOption[] = [];
      const videoInputs: MediaDeviceOption[] = [];
      const audioOutputs: MediaDeviceOption[] = [];

      list.forEach((d) => {
        if (d.kind === 'audioinput') {
          audioInputs.push({
            deviceId: d.deviceId,
            label: d.label || `麦克风 ${audioInputs.length + 1}`,
          });
        } else if (d.kind === 'videoinput') {
          videoInputs.push({
            deviceId: d.deviceId,
            label: d.label || `摄像头 ${videoInputs.length + 1}`,
          });
        } else if (d.kind === 'audiooutput') {
          audioOutputs.push({
            deviceId: d.deviceId,
            label: d.label || `扬声器 ${audioOutputs.length + 1}`,
          });
        }
      });

      setDevices({ audioInputs, videoInputs, audioOutputs });
    } catch {
      // Ignore permission or device enumeration errors
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    navigator.mediaDevices.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices.removeEventListener?.('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  return { devices, refreshDevices };
}
