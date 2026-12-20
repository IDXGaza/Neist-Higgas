import React, { useEffect, useRef, useState } from 'react';
import { GameAssets } from '../assets/assetLoader';
import {
  TROPHIES,
  getCharacterObjectiveSpec,
  getPlayerIdentityColor,
} from '../game/constants';
import { soundEngine } from '../audio/soundEngine';
import { PreMatchCueEvent } from '../rendering/arenaScene';
import { GameSnapshot, HudSettings } from '../types/game';
import { CharacterFaceIcon } from './CharacterFaceIcon';
import { Shield, Sparkles, Trophy } from 'lucide-react';

interface PreMatchOverlayProps {
  snapshot: GameSnapshot;
  myId: string;
  assets: GameAssets;
  hudSettings: HudSettings;
  lastCue: PreMatchCueEvent | null;
}

export const PreMatchOverlay: React.FC<PreMatchOverlayProps> = ({
  snapshot,
  myId,
  assets,
  hudSettings,
  lastCue,
}) => {
  const me = snapshot.players[myId];
  const players = Object.values(snapshot.players).sort((a, b) => a.slotIndex - b.slotIndex);

  const [revealedCount, setRevealedCount] = useState(0);
  const [goBannerVisible, setGoBannerVisible] = useState(false);
  const [goFlashVisible, setGoFlashVisible] = useState(false);
  const prevMatchPhaseRef = useRef<GameSnapshot['matchPhase']>(snapshot.matchPhase);

  // Sequential manga card slams during Phase 0 (0..2.5s)
  useEffect(() => {
    if (snapshot.matchPhase !== 'countdown' || snapshot.preMatchPhase !== 0) {
      return;
    }
    setRevealedCount(0);
    const timers: number[] = [];
    players.forEach((_, idx) => {
      const t = window.setTimeout(() => {
        setRevealedCount((cur) => Math.max(cur, idx + 1));
        soundEngine.play('preMatchSlam');
      }, idx * 180 + 80);
      timers.push(t);
    });
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
    // Only run once when Phase 0 begins
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.matchPhase, snapshot.preMatchPhase]);

  // GO! Flash + 3.2s Objective Reveal right as matchPhase becomes 'playing'
  useEffect(() => {
    if (prevMatchPhaseRef.current === 'countdown' && snapshot.matchPhase === 'playing') {
      setGoBannerVisible(true);
      if (!hudSettings.reduceFlashes) {
        setGoFlashVisible(true);
        const ft = window.setTimeout(() => setGoFlashVisible(false), 320);
        const gt = window.setTimeout(() => setGoBannerVisible(false), 3400);
        prevMatchPhaseRef.current = snapshot.matchPhase;
        return () => {
          window.clearTimeout(ft);
          window.clearTimeout(gt);
        };
      }
      const gt = window.setTimeout(() => setGoBannerVisible(false), 3400);
      prevMatchPhaseRef.current = snapshot.matchPhase;
      return () => window.clearTimeout(gt);
    }
    prevMatchPhaseRef.current = snapshot.matchPhase;
  }, [snapshot.matchPhase, hudSettings.reduceFlashes]);

  if (!me) return null;
  const charSpec = getCharacterObjectiveSpec(me.skinId);

  // Phase 0: VS Roster Grid (Strictly ZERO red!)
  if (snapshot.matchPhase === 'countdown' && snapshot.preMatchPhase === 0) {
    return (
      <div
        data-testid="prematch-vs-roster"
        className="fixed inset-0 z-30 pointer-events-none flex flex-col items-center justify-center bg-[#140e2e]/78 px-4 py-3"
      >
        <div className="mb-3 flex items-center gap-3 flex-wrap justify-center">
          <div className="bg-yellow-300 border-4 border-[#111118] px-5 py-1.5 rounded-2xl shadow-[5px_5px_0_#111118] -rotate-2">
            <span className="manga-title-text text-3xl sm:text-4xl text-[#111118]">
              SAFE SNATCHERS!
            </span>
          </div>
          <div className="bg-cyan-300 border-4 border-[#111118] px-4 py-1.5 rounded-2xl shadow-[5px_5px_0_#111118] rotate-2 flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#111118]" />
            <span className="font-black text-lg sm:text-xl text-[#111118]">
              TROPHY RAID · FIRST TO {snapshot.trophiesToWin}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 w-full max-w-4xl">
          {players.map((p, idx) => {
            const visible = idx < revealedCount;
            const col = getPlayerIdentityColor(p.slotIndex);
            const trophy = TROPHIES.find((t) => t.id === p.trophyId) ?? TROPHIES[0];
            const isMe = p.id === myId;
            return (
              <div
                key={p.id}
                style={{
                  borderColor: '#111118',
                  backgroundColor: isMe ? '#fef08a' : '#ffffff',
                }}
                className={`border-4 rounded-2xl p-2.5 flex items-center gap-2.5 shadow-[4px_4px_0_#111118] transition-all duration-150 ${
                  visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-125 -translate-y-4'
                }`}
              >
                <div
                  style={{ backgroundColor: col }}
                  className="p-1 rounded-xl border-2 border-[#111118] shrink-0"
                >
                  <CharacterFaceIcon skinId={p.skinId} size={40} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="font-black text-xs sm:text-sm text-[#111118] truncate">
                      {p.name}
                    </span>
                    {isMe && (
                      <span className="bg-purple-700 text-yellow-300 text-[9px] font-black px-1.5 py-0.5 rounded">
                        YOU
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 mt-0.5">
                    <img
                      src={assets.trophies[p.trophyId]}
                      alt={trophy.name}
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 object-contain shrink-0"
                    />
                    <span className="text-[10px] font-bold text-slate-700 truncate">
                      {trophy.name}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Phase 1: Floating Safe Nameplate during 3D Safe Flyover
  if (snapshot.matchPhase === 'countdown' && snapshot.preMatchPhase === 1) {
    const flyName = lastCue?.type === 'flyover_safe' ? lastCue.safeOwnerName : me.name;
    const flyId = lastCue?.type === 'flyover_safe' ? lastCue.safeOwnerId : myId;
    const flySlot = lastCue?.type === 'flyover_safe' ? (lastCue.slotIndex ?? 0) : me.slotIndex;
    const col = getPlayerIdentityColor(flySlot);
    const isMySafe = flyId === myId;
    const flyPlayer = flyId ? snapshot.players[flyId] : me;

    return (
      <div
        data-testid="prematch-safe-flyover"
        className="fixed inset-x-0 bottom-8 z-30 pointer-events-none flex flex-col items-center gap-2 px-4"
      >
        <div
          style={{ borderColor: '#111118' }}
          className="bg-white border-4 rounded-2xl px-5 py-2.5 flex items-center gap-3 shadow-[5px_5px_0_#111118]"
        >
          <div
            style={{ backgroundColor: col }}
            className="w-9 h-9 rounded-xl border-2 border-[#111118] flex items-center justify-center text-white"
          >
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-purple-700">
              {isMySafe ? 'YOUR HOME VAULT' : 'ARENA FLYOVER · SAFE SPOTLIGHT'}
            </div>
            <div className="font-black text-lg text-[#111118]">
              {flyName}&apos;s Safe
            </div>
          </div>
          {flyPlayer && (
            <img
              src={assets.trophies[flyPlayer.trophyId]}
              alt="Safe Trophy"
              referrerPolicy="no-referrer"
              className="w-9 h-9 object-contain ml-2"
            />
          )}
        </div>
      </div>
    );
  }

  // Phase 2: Look-around unlocked banner while 3D halftone 3-2-1 stands in front of camera
  if (snapshot.matchPhase === 'countdown' && snapshot.preMatchPhase === 2) {
    return (
      <div
        data-testid="prematch-countdown-banner"
        className="fixed inset-x-0 top-[188px] sm:top-20 z-30 pointer-events-none flex justify-center px-4"
      >
        <div className="bg-purple-800/95 text-yellow-300 border-4 border-[#111118] px-5 py-1.5 rounded-2xl font-black text-sm shadow-[4px_4px_0_#111118]">
          DRAG RIGHT SIDE TO LOOK AROUND · GET READY!
        </div>
      </div>
    );
  }

  // Phase 3: Brief "GO!" Flash + Trophy Raid Goal & Character Objective Reveal
  if (goBannerVisible) {
    return (
      <div className="fixed inset-0 z-10 pointer-events-none flex flex-col items-center justify-start pt-[192px] sm:pt-20 px-4">
        {goFlashVisible && (
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-yellow-200/45 pointer-events-none"
          />
        )}

        <div className="bg-yellow-300 border-4 border-[#111118] px-8 py-2 rounded-3xl shadow-[6px_6px_0_#111118] mb-3 animate-bounce">
          <span className="manga-title-text text-5xl text-[#111118]">GO!!</span>
        </div>

        <div
          data-testid="prematch-objective-reveal"
          className="bg-white border-4 border-[#111118] rounded-2xl px-5 py-3 max-w-md w-full shadow-[5px_5px_0_#111118] flex items-center gap-3"
        >
          <div className="bg-purple-700 text-yellow-300 w-11 h-11 rounded-xl border-2 border-[#111118] flex items-center justify-center shrink-0">
            <Trophy className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-wider text-purple-700 flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> TROPHY RAID · FIRST TO {snapshot.trophiesToWin}
            </div>
            <div className="font-black text-sm text-[#111118]">
              Objective: {charSpec.name} → {charSpec.ultName}
            </div>
            <div className="text-xs font-bold text-slate-700 leading-snug">
              {charSpec.description}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
