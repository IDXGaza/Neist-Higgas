import React from 'react';
import { GameAssets } from '../assets/assetLoader';
import { getPlayerIdentityColor, normalizeSkinId } from '../game/constants';
import { MatchResultSummary } from '../types/game';
import { Trophy, Home, RotateCcw } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { CharacterFaceIcon } from './CharacterFaceIcon';

interface VictoryModalProps {
  summary: MatchResultSummary;
  assets: GameAssets;
  canPlayAgain: boolean;
  onPlayAgain: () => void;
  onMainMenu: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  summary,
  assets,
  canPlayAgain,
  onPlayAgain,
  onMainMenu,
}) => {
  const headline =
    summary.reason === 'host_left'
      ? 'HOST DISCONNECTED'
      : summary.reason === 'timeout'
        ? "TIME'S UP! TROPHY RAID WINNER!"
        : 'TROPHY RAID VICTORY!';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-label="Match Results"
    >
      <div className="manga-panel w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-5 sm:p-6 text-center">
        <div className="inline-flex items-center gap-2 bg-yellow-300 border-3 border-[#111118] px-4 py-1 rounded-xl font-black text-xs uppercase mb-2">
          <Trophy className="w-4 h-4" />
          {headline}
        </div>

        {summary.reason !== 'host_left' && (
          <div className="flex items-center justify-center gap-4 my-3">
            <CharacterFaceIcon skinId={normalizeSkinId(summary.winnerSkinId)} size={76} />
            <div className="text-left">
              <div className="manga-title-text text-3xl sm:text-4xl text-yellow-400">
                {summary.winnerName} WINS!
              </div>
              <div className="text-sm font-black text-slate-700">
                Trophy Raid Target: {summary.trophiesToWin} Trophies
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2 my-4 text-left">
          {summary.standings.map((row, idx) => (
            <div
              key={row.id}
              className={`border-3 border-[#111118] rounded-xl px-3 py-2 flex items-center justify-between gap-2 ${
                idx === 0 && summary.reason !== 'host_left' ? 'bg-yellow-100' : 'bg-white'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-black text-lg w-6 text-center tabular-nums">#{idx + 1}</span>
                <span
                  style={{ backgroundColor: getPlayerIdentityColor(row.slotIndex) }}
                  className="w-2.5 h-8 rounded-full border border-[#111118] shrink-0"
                />
                <CharacterFaceIcon skinId={normalizeSkinId(row.skinId)} size={36} />
                <img
                  src={assets.trophies[row.trophyId]}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 object-contain shrink-0"
                />
                <div className="font-black text-sm text-[#111118] truncate">{row.name}</div>
              </div>

              <div className="flex items-center gap-3 text-xs font-black tabular-nums shrink-0">
                <span className="bg-yellow-200 border border-[#111118] px-2 py-0.5 rounded-lg">
                  Trophies: {row.deliveriesCount}/{summary.trophiesToWin}
                </span>
                <span className="hidden sm:inline">Stored: {row.foreignTrophiesCount}</span>
                <span>Hits: {row.punchesLanded}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap justify-center gap-3 mt-4">
          {canPlayAgain && (
            <button
              type="button"
              data-start="true"
              onClick={() => {
                soundEngine.play('uiClick');
                onPlayAgain();
              }}
              className="manga-btn bg-emerald-400 text-[#111118] px-6 py-3 rounded-xl font-black text-base flex items-center gap-2"
            >
              <RotateCcw className="w-5 h-5" />
              Play Again
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onMainMenu();
            }}
            className="manga-btn bg-white text-[#111118] px-6 py-3 rounded-xl font-black text-base flex items-center gap-2"
          >
            <Home className="w-5 h-5" />
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
};
