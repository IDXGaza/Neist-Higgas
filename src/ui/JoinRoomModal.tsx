import React, { useState } from 'react';
import { GameAssets } from '../assets/assetLoader';
import { TROPHIES, formatPlayerName, normalizeSkinId } from '../game/constants';
import { LobbyPlayer, RoomSettings } from '../types/game';
import { LogIn, X, AlertCircle, Loader2 } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { CharacterFaceIcon } from './CharacterFaceIcon';

interface JoinRoomModalProps {
  connectedRoomCode: string | null;
  lobbyPlayers: LobbyPlayer[];
  lobbySettings: RoomSettings | null;
  assets: GameAssets;
  onJoin: (code: string) => Promise<void>;
  onClose: () => void;
}

export const JoinRoomModal: React.FC<JoinRoomModalProps> = ({
  connectedRoomCode,
  lobbyPlayers,
  lobbySettings,
  assets,
  onJoin,
  onClose,
}) => {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.play('uiClick');
    setError(null);
    const cleaned = code.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError('Enter a valid room code (at least 4 characters).');
      return;
    }
    setJoining(true);
    try {
      await onJoin(cleaned);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-label="Enter Room Code"
    >
      <div className="manga-panel w-full max-w-md rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between border-b-4 border-[#111118] pb-3 mb-4">
          <h2 className="manga-title-text text-3xl text-cyan-400">
            {connectedRoomCode ? `ROOM ${connectedRoomCode}` : 'ENTER ROOM CODE'}
          </h2>
          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onClose();
            }}
            aria-label="Close Join Room"
            className="manga-btn bg-rose-500 text-white px-3 py-1.5 rounded-xl font-black"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!connectedRoomCode ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="join-code-input"
                className="block font-black text-xs uppercase tracking-wider mb-1 text-slate-700"
              >
                Host Room Code
              </label>
              <input
                id="join-code-input"
                type="text"
                maxLength={8}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. K9PX4M"
                className="w-full px-4 py-3 bg-white border-3 border-[#111118] rounded-xl font-black text-2xl tracking-widest text-center uppercase text-[#111118] focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="bg-rose-100 border-3 border-[#111118] rounded-xl p-3 flex items-center gap-2 text-rose-800 font-bold text-sm"
              >
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={joining}
              className="manga-btn w-full bg-cyan-400 text-[#111118] py-3 rounded-xl font-black text-lg flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {joining ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Connecting...
                </>
              ) : (
                <>
                  <LogIn className="w-5 h-5" />
                  Join Room
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="bg-emerald-100 border-3 border-[#111118] rounded-xl p-3 font-black text-sm text-emerald-900">
              Connected! Waiting for host to start the match...
              {lobbySettings && (
                <div className="text-xs font-bold text-emerald-800 mt-1">
                  Trophy Raid: {lobbySettings.trophiesToWin} to win ·{' '}
                  {lobbySettings.matchLengthMinutes}m · Boxes: {lobbySettings.boxFrequency} · Safes:{' '}
                  {lobbySettings.safeToughness}
                </div>
              )}
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {lobbyPlayers.map((p) => {
                const trophy = TROPHIES.find((t) => t.id === p.trophyId) ?? TROPHIES[0];
                return (
                  <div
                    key={p.id}
                    className="bg-white border-2 border-[#111118] rounded-xl p-2 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <CharacterFaceIcon skinId={normalizeSkinId(p.skinId)} size={36} />
                      <span className="font-black text-sm">{formatPlayerName(p.name, p.slotIndex)}</span>
                    </div>
                    <img
                      src={assets.trophies[p.trophyId]}
                      alt={trophy.name}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 object-contain"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
