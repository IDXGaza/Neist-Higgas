import React from 'react';

interface LoadingScreenProps {
  progress: number;
  status: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress, status }) => {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#15182c] halftone-bg p-6">
      <div className="manga-panel max-w-md w-full p-6 rounded-2xl text-center">
        <div className="inline-block bg-yellow-300 border-3 border-[#111118] px-4 py-1 rounded-lg font-black text-xs uppercase tracking-widest mb-3">
          3D Manga Heist Arena
        </div>
        <h1 className="manga-title-text text-4xl sm:text-5xl text-yellow-400 mb-2">
          SAFE SNATCHERS!
        </h1>
        <p data-testid="loading-status" className="text-sm font-black text-slate-800 mb-4 min-h-[2.5rem] flex items-center justify-center">
          {status}
        </p>
        <div className="w-full h-7 bg-slate-200 border-3 border-[#111118] rounded-xl overflow-hidden p-0.5">
          <div
            className="h-full bg-rose-500 rounded-lg transition-all duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs font-black text-slate-600">
          <span>{status.includes('QA') ? '1P ASSET QA GATE' : 'ASSET VAULT CACHE'}</span>
          <span className="text-lg tabular-nums text-[#111118]">{pct}%</span>
        </div>
      </div>
    </div>
  );
};
