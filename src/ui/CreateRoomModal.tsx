import React, { useState } from 'react';
import { GameAssets } from '../assets/assetLoader';
import {
  TROPHIES,
  TROPHY_RAID_CONFIG,
  formatPlayerName,
  normalizeSkinId,
} from '../game/constants';
import { getEffectiveTrophiesToWin } from '../game/rules';
import {
  BoxSpawnFrequency,
  LobbyPlayer,
  MatchLengthMinutes,
  RoomSettings,
  SafeToughness,
} from '../types/game';
import { Copy, Check, Play, X, Bot, Trophy, Minus, Plus } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { CharacterFaceIcon } from './CharacterFaceIcon';

interface CreateRoomModalProps {
  roomCode: string;
  settings: RoomSettings;
  players: LobbyPlayer[];
  assets: GameAssets;
  onUpdateSettings: (next: RoomSettings) => void;
  onStartMatch: () => void;
  onClose: () => void;
}

export const CreateRoomModal: React.FC<CreateRoomModalProps> = ({
  roomCode,
  settings,
  players,
  assets,
  onUpdateSettings,
  onStartMatch,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const projectedPlayerCount = settings.fillWithBots
    ? settings.maxPlayers
    : Math.max(2, players.length);
  const maxOpponents = Math.max(1, projectedPlayerCount - 1);
  const effectiveTarget = getEffectiveTrophiesToWin(settings, projectedPlayerCount);

  const setTrophiesToWin = (raw: number) => {
    const clamped = Math.max(
      TROPHY_RAID_CONFIG.minTrophiesToWin,
      Math.min(TROPHY_RAID_CONFIG.maxTrophiesToWin, Math.round(raw || 1)),
    );
    onUpdateSettings({ ...settings, trophiesToWin: clamped });
  };

  const handleCopy = async () => {
    soundEngine.play('uiClick');
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 sm:p-5"
      role="dialog"
      aria-label="Create Room Lobby"
    >
      <div className="manga-panel w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b-4 border-[#111118] pb-3 mb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="manga-title-text text-3xl text-yellow-400">HOST ROOM · TROPHY RAID</h2>
            <div className="bg-yellow-300 border-3 border-[#111118] px-3 py-1 rounded-xl flex items-center gap-2">
              <span className="text-xs font-black uppercase text-slate-700">Code:</span>
              <span
                data-testid="room-code-text"
                className="font-black text-2xl tracking-widest tabular-nums text-[#111118]"
              >
                {roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy Room Code"
                className="manga-btn bg-white px-2.5 py-1 rounded-lg font-black text-xs flex items-center gap-1"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? 'Copied!' : 'Share'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onClose();
            }}
            aria-label="Close Lobby"
            className="manga-btn bg-rose-500 text-white px-3 py-1.5 rounded-xl font-black"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Room Settings */}
          <div className="md:col-span-6 space-y-3">
            <div className="font-black text-xs uppercase tracking-wider text-slate-700">
              Trophy Raid Settings
            </div>

            {/* Trophies to Win Numeric Stepper (1..15) */}
            <div className="bg-amber-50 border-3 border-[#111118] rounded-2xl p-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="trophies-to-win-input"
                  className="text-xs font-black flex items-center gap-1.5 text-[#111118]"
                >
                  <Trophy className="w-4 h-4 text-amber-500" />
                  Trophies to win (1–15)
                </label>
                <span className="text-[11px] font-black text-purple-700">
                  Active Target: {effectiveTarget} (cap 3×{maxOpponents} opp)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="trophies-minus-btn"
                  aria-label="Decrease Trophies to Win"
                  onClick={() => {
                    soundEngine.play('uiClick');
                    setTrophiesToWin(settings.trophiesToWin - 1);
                  }}
                  className="manga-btn bg-white w-10 h-10 rounded-xl flex items-center justify-center font-black"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="trophies-to-win-input"
                  data-testid="trophies-to-win-input"
                  type="number"
                  min={TROPHY_RAID_CONFIG.minTrophiesToWin}
                  max={TROPHY_RAID_CONFIG.maxTrophiesToWin}
                  value={settings.trophiesToWin}
                  onChange={(e) => setTrophiesToWin(Number(e.target.value))}
                  className="flex-1 text-center py-2 bg-white border-3 border-[#111118] rounded-xl font-black text-lg tabular-nums text-[#111118]"
                />
                <button
                  type="button"
                  data-testid="trophies-plus-btn"
                  aria-label="Increase Trophies to Win"
                  onClick={() => {
                    soundEngine.play('uiClick');
                    setTrophiesToWin(settings.trophiesToWin + 1);
                  }}
                  className="manga-btn bg-yellow-300 w-10 h-10 rounded-xl flex items-center justify-center font-black"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-black mb-1">Match Length</span>
              <div className="grid grid-cols-4 gap-2">
                {([3, 5, 8, 12] as MatchLengthMinutes[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      soundEngine.play('uiClick');
                      onUpdateSettings({ ...settings, matchLengthMinutes: m });
                    }}
                    className={`manga-btn py-1.5 rounded-xl font-black text-sm ${
                      settings.matchLengthMinutes === m ? 'bg-yellow-300' : 'bg-white'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-black mb-1">Item Box Frequency</span>
              <div className="grid grid-cols-4 gap-2">
                {(['low', 'normal', 'high', 'chaos'] as BoxSpawnFrequency[]).map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => {
                      soundEngine.play('uiClick');
                      onUpdateSettings({ ...settings, boxFrequency: freq });
                    }}
                    className={`manga-btn py-1.5 rounded-xl font-black text-xs uppercase ${
                      settings.boxFrequency === freq ? 'bg-cyan-300' : 'bg-white'
                    }`}
                  >
                    {freq}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="max-players-select" className="block text-xs font-black mb-1">
                  Max Players (2–8)
                </label>
                <select
                  id="max-players-select"
                  value={settings.maxPlayers}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, maxPlayers: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 bg-white border-3 border-[#111118] rounded-xl font-black text-sm"
                >
                  {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} Players
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-black mb-1">Safe Toughness</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['soft', 'normal', 'hard'] as SafeToughness[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        soundEngine.play('uiClick');
                        onUpdateSettings({ ...settings, safeToughness: t });
                      }}
                      className={`manga-btn py-2 rounded-xl font-black text-xs uppercase ${
                        settings.safeToughness === t ? 'bg-orange-300' : 'bg-white'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.play('uiClick');
                onUpdateSettings({ ...settings, fillWithBots: !settings.fillWithBots });
              }}
              className={`manga-btn w-full py-2 px-3 rounded-xl font-black text-xs flex items-center justify-between ${
                settings.fillWithBots ? 'bg-lime-300' : 'bg-white'
              }`}
            >
              <span className="flex items-center gap-2">
                <Bot className="w-4 h-4" />
                Fill Empty Slots With Practice Bots
              </span>
              <span>{settings.fillWithBots ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          {/* Connected Players List */}
          <div className="md:col-span-6 flex flex-col">
            <div className="font-black text-xs uppercase tracking-wider text-slate-700 mb-2">
              Connected Players ({players.length} / {settings.maxPlayers})
            </div>
            <div className="flex-1 bg-sky-50 border-3 border-[#111118] rounded-2xl p-3 space-y-2 max-h-64 overflow-y-auto">
              {players.map((p) => {
                const trophy = TROPHIES.find((t) => t.id === p.trophyId) ?? TROPHIES[0];
                return (
                  <div
                    key={p.id}
                    className="bg-white border-2 border-[#111118] rounded-xl p-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <CharacterFaceIcon skinId={normalizeSkinId(p.skinId)} size={40} />
                      <div>
                        <div className="font-black text-sm text-[#111118]">
                          {formatPlayerName(p.name, p.slotIndex)}{' '}
                          {p.isHost && (
                            <span className="bg-yellow-300 border border-[#111118] px-1.5 py-0.5 rounded text-[10px]">
                              HOST
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-bold text-slate-600">{trophy.name}</div>
                      </div>
                    </div>
                    <img
                      src={assets.trophies[p.trophyId]}
                      alt={trophy.name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 object-contain"
                    />
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.play('uiClick');
                onStartMatch();
              }}
              className="manga-btn mt-4 w-full bg-emerald-400 text-[#111118] py-3.5 rounded-2xl font-black text-xl flex items-center justify-center gap-2"
            >
              <Play className="w-6 h-6 fill-current" />
              START MATCH NOW!
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
