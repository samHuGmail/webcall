import React from 'react';
import { Phone, Trash2, Video } from 'lucide-react';
import type { CallRecord } from '../lib/history';
import { formatDuration, formatRelativeTime, getPlatformLabel } from '../lib/platform';
import type { CallMode } from '../../shared/signaling';

interface HistoryViewProps {
  records: CallRecord[];
  onRedial: (roomId: string, mode: CallMode) => void;
  onClear: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ records, onRedial, onClear }) => {
  return (
    <section className="mx-auto w-full max-w-3xl">
      <div className="flex items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">最近通话记录</h1>
          <p className="mt-1 text-sm text-slate-500">仅保存在当前设备浏览器本地，方便快速回拨。</p>
        </div>
        {records.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 transition hover:bg-slate-200/60 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-4 w-4" />
            <span>清空</span>
          </button>
        )}
      </div>

      {records.length === 0 ? (
        <div className="mt-8 rounded-2xl bg-white px-6 py-16 text-center ring-1 ring-slate-200">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Phone className="h-5 w-5" />
          </div>
          <p className="mt-4 text-sm font-medium text-slate-900">暂无通话记录</p>
          <p className="mt-1 text-sm text-slate-500">完成一次通话后，房间号和时长会自动记录在这里。</p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200 rounded-2xl bg-white ring-1 ring-slate-200">
          {records.map((rec) => (
            <li
              key={rec.id}
              className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    rec.mode === 'video'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {rec.mode === 'video' ? (
                    <Video className="h-4 w-4" />
                  ) : (
                    <Phone className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {rec.peerName}
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                      {rec.roomId}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span>{rec.mode === 'video' ? '视频通话' : '语音通话'}</span>
                    {rec.peerPlatform && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{getPlatformLabel(rec.peerPlatform)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {rec.connected ? formatDuration(rec.durationSec) : '未接通'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeTime(rec.timestamp)}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onRedial(rec.roomId, rec.mode)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white transition hover:bg-slate-800 active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                {rec.mode === 'video' ? (
                  <Video className="h-3.5 w-3.5" />
                ) : (
                  <Phone className="h-3.5 w-3.5" />
                )}
                <span>回拨</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
